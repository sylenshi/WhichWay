import React from "react";

export default function ConditionStatus({ status = "待核实", redline = false }) {
  if (status === "个人取舍") return null;
  if (status === "满足") {
    return (
      <span className="status-tag ok">
        <span className="signal-dot ok" aria-hidden="true" />
        满足
      </span>
    );
  }
  if (status === "部分满足") {
    return (
      <span className="status-tag partial">
        <span className="signal-dot partial" aria-hidden="true" />
        部分满足
      </span>
    );
  }
  if (status === "不满足") {
    return (
      <span className={`status-tag ${redline ? "redline" : "no"}`}>
        <span
          className={`signal-dot ${redline ? "redline" : "no"}`}
          aria-hidden="true"
        />
        {redline ? "低于底线" : "不满足"}
      </span>
    );
  }
  return (
    <span className="status-tag pending">
      <span className="signal-dot pending" aria-hidden="true" />
      待核实
    </span>
  );
}
