import React from "react";

interface ControlsProps {
  onAnalyze: () => void;
  onFormat: () => void;
  onPlay: () => void;
  onPause: () => void;
  onStepForward: () => void;
  onStepBack: () => void;
  onStop: () => void;
  onSpeedChange: (speed: number) => void;
  isPlaying: boolean;
  isAnalyzing: boolean;
  isRunning: boolean;
  isFormatting: boolean;
  currentStep: number;
  totalSteps: number;
  speed: number;
  hasEvents: boolean;
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 12px",
    background: "#1a1a1a",
    borderRadius: 8,
  },
  buttonGroup: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  button: {
    background: "#262626",
    border: "none",
    borderRadius: 6,
    padding: "8px 12px",
    color: "#ccc",
    cursor: "pointer",
    fontSize: 12,
    transition: "background 0.15s",
  },
  buttonDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },
  analyzeButton: {
    background: "#22c55e",
    color: "#000",
    fontWeight: 600,
  },
  formatButton: {
    background: "#8b5cf6",
    color: "#fff",
    fontWeight: 500,
  },
  playButton: {
    background: "#3b82f6",
    color: "#fff",
  },
  separator: {
    width: 1,
    height: 24,
    background: "#333",
    margin: "0 8px",
  },
  speedSelect: {
    background: "#262626",
    border: "1px solid #333",
    borderRadius: 6,
    padding: "6px 8px",
    color: "#ccc",
    fontSize: 11,
    cursor: "pointer",
  },
  stepCounter: {
    marginLeft: "auto",
    fontSize: 11,
    color: "#666",
    fontFamily: '"SF Mono", monospace',
    minWidth: 60,
    textAlign: "right" as const,
  },
};

const Controls: React.FC<ControlsProps> = ({
  onAnalyze,
  onFormat,
  onPlay,
  onPause,
  onStepForward,
  onStepBack,
  onStop,
  onSpeedChange,
  isPlaying,
  isAnalyzing,
  isRunning,
  isFormatting,
  currentStep,
  totalSteps,
  speed,
  hasEvents,
}) => {
  const playbackDisabled = !hasEvents || isRunning;
  const canStepBack = hasEvents && !isRunning && !isPlaying && currentStep > 1;
  const canStepForward = hasEvents && !isRunning && !isPlaying && currentStep < totalSteps;

  const getButtonStyle = (
    isDisabled: boolean,
    variant?: "analyze" | "play" | "format"
  ): React.CSSProperties => {
    const base = { ...styles.button };

    if (variant === "analyze") {
      Object.assign(base, styles.analyzeButton);
    } else if (variant === "play") {
      Object.assign(base, styles.playButton);
    } else if (variant === "format") {
      Object.assign(base, styles.formatButton);
    }

    if (isDisabled) {
      Object.assign(base, styles.buttonDisabled);
    }

    return base;
  };

  const handleButtonHover = (
    e: React.MouseEvent<HTMLButtonElement>,
    isEntering: boolean
  ) => {
    const button = e.currentTarget;
    if (button.disabled) return;

    if (isEntering) {
      button.style.background = "#333";
    } else {
      // Reset to original background
      const variant = button.dataset.variant;
      if (variant === "analyze") {
        button.style.background = "#22c55e";
      } else if (variant === "play") {
        button.style.background = "#3b82f6";
      } else if (variant === "format") {
        button.style.background = "#8b5cf6";
      } else {
        button.style.background = "#262626";
      }
    }
  };

  return (
    <div style={styles.container}>
      {/* Analyze button */}
      <button
        style={getButtonStyle(isAnalyzing, "analyze")}
        onClick={onAnalyze}
        disabled={isAnalyzing}
        data-variant="analyze"
        onMouseEnter={(e) => handleButtonHover(e, true)}
        onMouseLeave={(e) => handleButtonHover(e, false)}
      >
        {isAnalyzing ? "Analyzing..." : "Analyze"}
      </button>

      {/* Format button */}
      <button
        style={getButtonStyle(isFormatting, "format")}
        onClick={onFormat}
        disabled={isFormatting}
        data-variant="format"
        onMouseEnter={(e) => handleButtonHover(e, true)}
        onMouseLeave={(e) => handleButtonHover(e, false)}
        title="Format code (fix indentation)"
      >
        {isFormatting ? "Formatting..." : "Format"}
      </button>

      <div style={styles.separator} />

      {/* Playback controls */}
      <div style={styles.buttonGroup}>
        {/* Play/Pause button */}
        <button
          style={getButtonStyle(playbackDisabled, "play")}
          onClick={isPlaying ? onPause : onPlay}
          disabled={playbackDisabled}
          data-variant="play"
          onMouseEnter={(e) => handleButtonHover(e, true)}
          onMouseLeave={(e) => handleButtonHover(e, false)}
          title={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? (
            <span style={{ fontFamily: "system-ui" }}>||</span>
          ) : (
            <span style={{ fontFamily: "system-ui" }}>&#9654;</span>
          )}
        </button>

        {/* Step Back button */}
        <button
          style={getButtonStyle(!canStepBack)}
          onClick={onStepBack}
          disabled={!canStepBack}
          onMouseEnter={(e) => handleButtonHover(e, true)}
          onMouseLeave={(e) => handleButtonHover(e, false)}
          title="Step backward"
        >
          <span style={{ fontFamily: "system-ui" }}>&#9664;</span>
        </button>

        {/* Step Forward button */}
        <button
          style={getButtonStyle(!canStepForward)}
          onClick={onStepForward}
          disabled={!canStepForward}
          onMouseEnter={(e) => handleButtonHover(e, true)}
          onMouseLeave={(e) => handleButtonHover(e, false)}
          title="Step forward"
        >
          <span style={{ fontFamily: "system-ui" }}>&#9654;</span>
        </button>

        {/* Stop button */}
        <button
          style={getButtonStyle(playbackDisabled)}
          onClick={onStop}
          disabled={playbackDisabled}
          onMouseEnter={(e) => handleButtonHover(e, true)}
          onMouseLeave={(e) => handleButtonHover(e, false)}
          title="Stop and reset"
        >
          Stop
        </button>
      </div>

      <div style={styles.separator} />

      {/* Speed selector */}
      <select
        style={styles.speedSelect}
        value={speed}
        onChange={(e) => onSpeedChange(Number(e.target.value))}
        title="Playback speed"
      >
        <option value={0.5}>0.5x</option>
        <option value={1}>1x</option>
        <option value={2}>2x</option>
      </select>

      {/* Step counter */}
      <div style={styles.stepCounter}>
        {currentStep} / {totalSteps}
      </div>
    </div>
  );
};

export default Controls;
