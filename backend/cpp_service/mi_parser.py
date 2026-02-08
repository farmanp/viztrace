"""
GDB Machine Interface (MI) output parser.

This module parses GDB/MI protocol output and converts it to TraceEvent format
compatible with the frontend visualization system.

GDB/MI output format:
- Async records: *stopped, =thread-selected, etc.
- Result records: ^done, ^running, ^error, etc.
- Stream records: ~"message", @"target", &"log"
- Notify async: =breakpoint-created, etc.

Reference: https://sourceware.org/gdb/onlinedocs/gdb/GDB_002fMI-Output-Syntax.html
"""

import re
from typing import Optional, Union
from dataclasses import dataclass, field


@dataclass
class MIResult:
    """Represents a parsed GDB/MI result record."""
    record_type: str  # done, running, error, connected, exit
    results: dict = field(default_factory=dict)


@dataclass
class MIAsyncRecord:
    """Represents a parsed GDB/MI async record."""
    async_class: str  # stopped, running, breakpoint-modified, etc.
    results: dict = field(default_factory=dict)


@dataclass
class MIStreamRecord:
    """Represents a parsed GDB/MI stream record."""
    stream_type: str  # console (~), target (@), log (&)
    content: str = ""


@dataclass
class FrameInfo:
    """Represents stack frame information from GDB."""
    level: int = 0
    func: str = ""
    file: str = ""
    line: int = 0
    addr: str = ""
    fullname: str = ""


@dataclass
class LocalVariable:
    """Represents a local variable with name and value."""
    name: str
    value: str
    type: str = ""


@dataclass
class TraceEvent:
    """
    Trace event compatible with frontend visualization.

    Attributes:
        type: Event type - 'line', 'call', 'return'
        line: Source line number
        function: Function name
        locals: Dictionary of local variable names to values
        return_value: Return value for 'return' events
    """
    type: str
    line: int
    function: str = ""
    locals: dict = field(default_factory=dict)
    return_value: Optional[str] = None

    def to_dict(self) -> dict:
        """Convert to dictionary for JSON serialization."""
        result = {
            "type": self.type,
            "line": self.line,
            "function": self.function,
            "locals": self.locals,
        }
        if self.return_value is not None:
            result["value"] = self.return_value
        return result


class MIParser:
    """
    Parser for GDB Machine Interface (MI) protocol output.

    Handles parsing of various GDB/MI record types and extraction
    of debugging information like frames, variables, and execution state.
    """

    # Regex patterns for MI output parsing
    RESULT_PATTERN = re.compile(r'^\^(\w+)(?:,(.*))?$')
    ASYNC_EXEC_PATTERN = re.compile(r'^\*(\w+)(?:,(.*))?$')
    ASYNC_STATUS_PATTERN = re.compile(r'^\+(\w+)(?:,(.*))?$')
    ASYNC_NOTIFY_PATTERN = re.compile(r'^=(\w+)(?:,(.*))?$')
    STREAM_CONSOLE_PATTERN = re.compile(r'^~"(.*)"$')
    STREAM_TARGET_PATTERN = re.compile(r'^@"(.*)"$')
    STREAM_LOG_PATTERN = re.compile(r'^&"(.*)"$')
    GDB_PROMPT_PATTERN = re.compile(r'^\(gdb\)\s*$')

    # Pattern for parsing key=value pairs in MI output
    KEY_VALUE_PATTERN = re.compile(r'(\w+)=')

    def __init__(self):
        """Initialize the parser."""
        self.pending_token: Optional[str] = None

    def parse_line(self, line: str) -> Optional[Union[MIResult, MIAsyncRecord, MIStreamRecord]]:
        """
        Parse a single line of GDB/MI output.

        Args:
            line: A line from GDB/MI output

        Returns:
            Parsed record or None if line is empty/prompt
        """
        line = line.strip()

        if not line or self.GDB_PROMPT_PATTERN.match(line):
            return None

        # Check for result record (^done, ^running, ^error, etc.)
        match = self.RESULT_PATTERN.match(line)
        if match:
            record_type = match.group(1)
            results_str = match.group(2) or ""
            return MIResult(
                record_type=record_type,
                results=self._parse_results(results_str)
            )

        # Check for exec async record (*stopped, *running, etc.)
        match = self.ASYNC_EXEC_PATTERN.match(line)
        if match:
            async_class = match.group(1)
            results_str = match.group(2) or ""
            return MIAsyncRecord(
                async_class=async_class,
                results=self._parse_results(results_str)
            )

        # Check for status async record (+download, etc.)
        match = self.ASYNC_STATUS_PATTERN.match(line)
        if match:
            async_class = match.group(1)
            results_str = match.group(2) or ""
            return MIAsyncRecord(
                async_class=async_class,
                results=self._parse_results(results_str)
            )

        # Check for notify async record (=breakpoint-modified, etc.)
        match = self.ASYNC_NOTIFY_PATTERN.match(line)
        if match:
            async_class = match.group(1)
            results_str = match.group(2) or ""
            return MIAsyncRecord(
                async_class=async_class,
                results=self._parse_results(results_str)
            )

        # Check for console stream (~"message")
        match = self.STREAM_CONSOLE_PATTERN.match(line)
        if match:
            return MIStreamRecord(
                stream_type="console",
                content=self._unescape_string(match.group(1))
            )

        # Check for target stream (@"message")
        match = self.STREAM_TARGET_PATTERN.match(line)
        if match:
            return MIStreamRecord(
                stream_type="target",
                content=self._unescape_string(match.group(1))
            )

        # Check for log stream (&"message")
        match = self.STREAM_LOG_PATTERN.match(line)
        if match:
            return MIStreamRecord(
                stream_type="log",
                content=self._unescape_string(match.group(1))
            )

        return None

    def _parse_results(self, results_str: str) -> dict:
        """
        Parse the results portion of an MI record.

        Args:
            results_str: Comma-separated key=value pairs

        Returns:
            Dictionary of parsed results
        """
        if not results_str:
            return {}

        results = {}
        pos = 0
        length = len(results_str)

        while pos < length:
            # Skip leading commas and whitespace
            while pos < length and results_str[pos] in ', ':
                pos += 1

            if pos >= length:
                break

            # Find the key
            key_end = results_str.find('=', pos)
            if key_end == -1:
                break

            key = results_str[pos:key_end]
            pos = key_end + 1

            if pos >= length:
                break

            # Parse the value
            value, new_pos = self._parse_value(results_str, pos)
            results[key] = value
            pos = new_pos

        return results

    def _parse_value(self, s: str, pos: int) -> tuple:
        """
        Parse a value starting at position pos.

        Values can be:
        - Strings: "..."
        - Tuples: {...}
        - Lists: [...]

        Args:
            s: The string to parse
            pos: Starting position

        Returns:
            Tuple of (parsed_value, new_position)
        """
        if pos >= len(s):
            return "", pos

        char = s[pos]

        if char == '"':
            # Parse string value
            return self._parse_string(s, pos)
        elif char == '{':
            # Parse tuple (dictionary)
            return self._parse_tuple(s, pos)
        elif char == '[':
            # Parse list
            return self._parse_list(s, pos)
        else:
            # Unknown format, try to extract until comma or end
            end = pos
            while end < len(s) and s[end] not in ',}]':
                end += 1
            return s[pos:end], end

    def _parse_string(self, s: str, pos: int) -> tuple:
        """Parse a quoted string value."""
        if pos >= len(s) or s[pos] != '"':
            return "", pos

        pos += 1  # Skip opening quote
        result = []
        while pos < len(s):
            char = s[pos]
            if char == '\\' and pos + 1 < len(s):
                # Handle escape sequences
                next_char = s[pos + 1]
                if next_char == 'n':
                    result.append('\n')
                elif next_char == 't':
                    result.append('\t')
                elif next_char == 'r':
                    result.append('\r')
                elif next_char == '"':
                    result.append('"')
                elif next_char == '\\':
                    result.append('\\')
                else:
                    result.append(next_char)
                pos += 2
            elif char == '"':
                pos += 1  # Skip closing quote
                break
            else:
                result.append(char)
                pos += 1

        return ''.join(result), pos

    def _parse_tuple(self, s: str, pos: int) -> tuple:
        """Parse a tuple (dictionary) value."""
        if pos >= len(s) or s[pos] != '{':
            return {}, pos

        pos += 1  # Skip opening brace
        result = {}

        while pos < len(s) and s[pos] != '}':
            # Skip whitespace and commas
            while pos < len(s) and s[pos] in ', ':
                pos += 1

            if pos >= len(s) or s[pos] == '}':
                break

            # Find the key
            key_end = s.find('=', pos)
            if key_end == -1 or key_end > s.find('}', pos):
                break

            key = s[pos:key_end]
            pos = key_end + 1

            # Parse the value
            value, pos = self._parse_value(s, pos)
            result[key] = value

        if pos < len(s) and s[pos] == '}':
            pos += 1  # Skip closing brace

        return result, pos

    def _parse_list(self, s: str, pos: int) -> tuple:
        """Parse a list value."""
        if pos >= len(s) or s[pos] != '[':
            return [], pos

        pos += 1  # Skip opening bracket
        result = []

        while pos < len(s) and s[pos] != ']':
            # Skip whitespace and commas
            while pos < len(s) and s[pos] in ', ':
                pos += 1

            if pos >= len(s) or s[pos] == ']':
                break

            # Check if this is a named item (key=value) or just a value
            equals_pos = s.find('=', pos)
            bracket_pos = s.find(']', pos)
            comma_pos = s.find(',', pos)

            # Determine boundaries
            if equals_pos != -1 and (bracket_pos == -1 or equals_pos < bracket_pos):
                # This looks like key=value, check if comma comes first
                if comma_pos == -1 or equals_pos < comma_pos:
                    # Parse as tuple
                    key = s[pos:equals_pos]
                    pos = equals_pos + 1
                    value, pos = self._parse_value(s, pos)
                    result.append({key: value})
                    continue

            # Parse as just a value
            value, pos = self._parse_value(s, pos)
            result.append(value)

        if pos < len(s) and s[pos] == ']':
            pos += 1  # Skip closing bracket

        return result, pos

    def _unescape_string(self, s: str) -> str:
        """Unescape a GDB/MI string."""
        result = []
        i = 0
        while i < len(s):
            if s[i] == '\\' and i + 1 < len(s):
                next_char = s[i + 1]
                if next_char == 'n':
                    result.append('\n')
                elif next_char == 't':
                    result.append('\t')
                elif next_char == 'r':
                    result.append('\r')
                elif next_char == '"':
                    result.append('"')
                elif next_char == '\\':
                    result.append('\\')
                else:
                    result.append(next_char)
                i += 2
            else:
                result.append(s[i])
                i += 1
        return ''.join(result)

    def extract_frame_info(self, results: dict) -> Optional[FrameInfo]:
        """
        Extract frame information from parsed MI results.

        Args:
            results: Parsed results dictionary containing 'frame' key

        Returns:
            FrameInfo object or None if not found
        """
        frame_data = results.get('frame')
        if not frame_data or not isinstance(frame_data, dict):
            return None

        return FrameInfo(
            level=int(frame_data.get('level', 0)),
            func=frame_data.get('func', ''),
            file=frame_data.get('file', ''),
            line=int(frame_data.get('line', 0)),
            addr=frame_data.get('addr', ''),
            fullname=frame_data.get('fullname', '')
        )

    def extract_locals(self, results: dict) -> dict:
        """
        Extract local variables from -stack-list-locals response.

        Args:
            results: Parsed results from ^done,locals=[...]

        Returns:
            Dictionary mapping variable names to values
        """
        locals_list = results.get('locals', [])
        if not isinstance(locals_list, list):
            return {}

        variables = {}
        for item in locals_list:
            if isinstance(item, dict):
                name = item.get('name', '')
                value = item.get('value', '')
                if name:
                    variables[name] = self._parse_cpp_value(value)

        return variables

    def extract_variables(self, results: dict) -> dict:
        """
        Extract variables from -stack-list-variables response.

        Args:
            results: Parsed results from ^done,variables=[...]

        Returns:
            Dictionary mapping variable names to values
        """
        vars_list = results.get('variables', [])
        if not isinstance(vars_list, list):
            return {}

        variables = {}
        for item in vars_list:
            if isinstance(item, dict):
                name = item.get('name', '')
                value = item.get('value', '')
                if name:
                    variables[name] = self._parse_cpp_value(value)

        return variables

    def _parse_cpp_value(self, value: str):
        """
        Parse a C++ value string into a Python value.

        Handles:
        - Integers: 42, -10, 0x1a
        - Floats: 3.14, -2.5e10
        - Strings: "hello"
        - Characters: 'a', 10 '\\n'
        - Pointers: 0x7fff...
        - Structs/arrays: {...}, [...]
        - Booleans: true, false

        Args:
            value: String representation of C++ value

        Returns:
            Parsed Python value
        """
        if not value:
            return None

        value = value.strip()

        # Handle booleans
        if value == 'true':
            return True
        if value == 'false':
            return False

        # Handle nullptr/NULL
        if value in ('0x0', '0', 'nullptr', 'NULL'):
            if value == '0x0' or value == 'nullptr' or value == 'NULL':
                return None
            return 0

        # Handle hex pointers - keep as string for display
        if value.startswith('0x') and len(value) > 4:
            return value

        # Handle integers (including hex)
        try:
            if value.startswith('0x') or value.startswith('-0x'):
                return int(value, 16)
            if value.isdigit() or (value.startswith('-') and value[1:].isdigit()):
                return int(value)
        except ValueError:
            pass

        # Handle floats
        try:
            if '.' in value or 'e' in value.lower():
                return float(value)
        except ValueError:
            pass

        # Handle character values like: 97 'a'
        char_match = re.match(r"(\d+)\s+'(.)'", value)
        if char_match:
            return char_match.group(2)

        # Handle string values
        if value.startswith('"') and value.endswith('"'):
            return value[1:-1]

        # Handle struct/class representation
        if value.startswith('{') and value.endswith('}'):
            return self._parse_struct_value(value)

        # Handle array values
        if value.startswith('[') and value.endswith(']'):
            return self._parse_array_value(value)

        # Return as-is for complex types
        return value

    def _parse_struct_value(self, value: str) -> dict:
        """Parse a struct/class value like {member1 = val1, member2 = val2}."""
        result = {}
        # Remove outer braces
        content = value[1:-1].strip()

        if not content:
            return result

        # Split by comma (but not inside nested braces/brackets)
        parts = self._split_members(content)

        for part in parts:
            part = part.strip()
            if '=' in part:
                # Handle "member = value" format
                eq_pos = part.find('=')
                name = part[:eq_pos].strip()
                val = part[eq_pos + 1:].strip()
                result[name] = self._parse_cpp_value(val)
            elif ':' in part:
                # Handle "member: value" format (some GDB versions)
                colon_pos = part.find(':')
                name = part[:colon_pos].strip()
                val = part[colon_pos + 1:].strip()
                result[name] = self._parse_cpp_value(val)

        return result

    def _parse_array_value(self, value: str) -> list:
        """Parse an array value like [1, 2, 3] or {1, 2, 3}."""
        result = []
        # Remove outer brackets/braces
        if value.startswith('[') and value.endswith(']'):
            content = value[1:-1].strip()
        elif value.startswith('{') and value.endswith('}'):
            content = value[1:-1].strip()
        else:
            content = value.strip()

        if not content:
            return result

        # Split by comma (but not inside nested structures)
        parts = self._split_members(content)

        for part in parts:
            part = part.strip()
            result.append(self._parse_cpp_value(part))

        return result

    def _split_members(self, content: str) -> list:
        """Split content by commas, respecting nested braces and brackets."""
        parts = []
        current = []
        depth = 0

        for char in content:
            if char in '{[(':
                depth += 1
                current.append(char)
            elif char in '}])':
                depth -= 1
                current.append(char)
            elif char == ',' and depth == 0:
                parts.append(''.join(current))
                current = []
            else:
                current.append(char)

        if current:
            parts.append(''.join(current))

        return parts

    def create_trace_event(
        self,
        event_type: str,
        frame: Optional[FrameInfo],
        locals_dict: dict,
        return_value: Optional[str] = None
    ) -> TraceEvent:
        """
        Create a TraceEvent from parsed GDB/MI data.

        Args:
            event_type: 'line', 'call', or 'return'
            frame: Frame information
            locals_dict: Dictionary of local variables
            return_value: Return value for 'return' events

        Returns:
            TraceEvent object
        """
        return TraceEvent(
            type=event_type,
            line=frame.line if frame else 0,
            function=frame.func if frame else "",
            locals=locals_dict,
            return_value=return_value
        )


def parse_stopped_event(parser: MIParser, results: dict) -> Optional[TraceEvent]:
    """
    Parse a *stopped event and create a TraceEvent.

    Args:
        parser: MIParser instance
        results: Parsed results from the *stopped record

    Returns:
        TraceEvent or None
    """
    reason = results.get('reason', '')
    frame = parser.extract_frame_info(results)

    if not frame:
        return None

    # Determine event type based on stop reason
    if reason == 'function-finished':
        return TraceEvent(
            type='return',
            line=frame.line,
            function=frame.func,
            locals={},
            return_value=results.get('return-value', '')
        )
    elif reason in ('breakpoint-hit', 'end-stepping-range', 'step-finished'):
        return TraceEvent(
            type='line',
            line=frame.line,
            function=frame.func,
            locals={}
        )
    elif reason == 'entry':
        return TraceEvent(
            type='call',
            line=frame.line,
            function=frame.func,
            locals={}
        )

    # Default to 'line' event for other stop reasons
    return TraceEvent(
        type='line',
        line=frame.line,
        function=frame.func,
        locals={}
    )
