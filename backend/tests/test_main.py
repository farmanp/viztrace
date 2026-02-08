from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_read_main():
    """Test the root endpoint (docs) to ensure app is running."""
    response = client.get("/docs")
    assert response.status_code == 200

def test_format_code_simple():
    """Test the /format endpoint with simple code."""
    # Use tabs to verify they are converted to 4 spaces
    code = "def foo():\n\tprint('hello')"
    response = client.post("/format", json={"code": code})
    assert response.status_code == 200
    assert response.json()["success"] is True
    # Should normalize indentation to 4 spaces
    assert "    print" in response.json()["code"]

def test_analyze_simple():
    """Test the /analyze endpoint with a simple function."""
    code = "def add(a, b): return a + b"
    response = client.post("/analyze", json={"code": code})
    assert response.status_code == 200
    data = response.json()
    assert "ast" in data
    assert "callGraph" in data
    assert "complexity" in data
    
    # Check AST nodes
    nodes = data["ast"]["nodes"]
    # The label format is "def add(a, b)" not "FunctionDef: add"
    assert any(n["label"] == "def add(a, b)" for n in nodes)

def test_run_simple():
    """Test the /run endpoint with a simple print."""
    code = "print('hello world')"
    response = client.post("/run", json={"code": code})
    assert response.status_code == 200
    data = response.json()
    assert "hello world" in data["stdout"]
    assert data["terminated"] is False  # Normal completion

def test_run_syntax_error():
    """Test the /run endpoint with a syntax error."""
    code = "print('hello"  # Missing closing quote
    response = client.post("/run", json={"code": code})
    assert response.status_code == 200
    data = response.json()
    assert data["terminated"] is True
    # The reason contains the specific syntax error message
    assert "Syntax error" in data["reason"]
    # And specifically unterminated string
    assert "unterminated string literal" in data["reason"] or "EOL while scanning string literal" in data["reason"]