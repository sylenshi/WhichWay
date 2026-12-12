import brandIcon from "../assets/whichway-symbol.png";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownRight,
  ArrowRight,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Compass,
  RotateCcw,
  ScanSearch,
  Users,
} from "lucide-react";
import "./styles.css";

const experts = [
  {
    name: "学业协调顾问",
    scope: "核对上课时间与到岗要求",
    icon: CalendarDays,
    className: "green",
    detail:
      "周三上课是硬约束。A 要求每周四天到岗，现有材料只说排班可沟通。B 到岗天数更少，也应确认到岗日能固定避开周三。",
  },
  {
    name: "实习转正顾问",
    scope: "核对留用承诺的可信度",
    icon: BriefcaseBusiness,
    className: "blue",
    detail:
      "B 的主管只口头提过转正。请 HR 确认本批次是否有留用名额、由谁考核，以及结果何时公布。在决策表里应把留用记为待确认。",
  },
  {
    name: "Offer 复核顾问",
    scope: "挑战可能改变推荐的假设",
    icon: ScanSearch,
    className: "amber",
    detail:
      "复核意见：每周四天到岗并不等于周三一定要到岗。如果 A 能书面保证周三免到岗，学业风险就不再是排除 A 的依据。下一步应比较 A 的导师资源和 B 的独立项目。",
  },
];

const options = [
  {
    id: "A",
    title: "平台产品实习",
    description: "每周到岗四天，有资深导师。周三能否免到岗，招聘方只回复「可以沟通」。",
  },
  {
    id: "B",
    title: "增长运营实习",
    description: "每周到岗三天，可独立做增长实验。主管口头提过转正，名额和时间未确认。",
  },
];

const answers = [
  { id: "confirmed", label: "有，已书面确认" },
  { id: "required", label: "明确要求周三到岗" },
  { id: "unknown", label: "暂时没拿到确认" },
];

const recommendation = {
  pending: ["暂时优先 B，给 A 保留一次核实机会", "先确认两边能否固定避开周三。A 的书面排班结果可能改变推荐。"],
  confirmed: [
    "把 A 放回比较，按项目目标决定",
    "A 的周三约束已解决。重视导师指导可倾向 A，重视独立交付可倾向 B。B 的排班与留用还需核实。",
  ],
  required: ["排除 A，核实 B 的固定排班", "A 与周三课程直接冲突。接受 B 前请确认三天到岗能固定避开周三。"],
  unknown: [
    "保留 B 为优先选项",
    "A 的排班仍待核实。如果回复截止前拿不到书面确认，先按课程约束评估 B，并核实 B 的具体到岗日。",
  ],
};

function findingsFor(answer) {
  return [
    {
      id: "schedule",
      label: "影响选择的条件",
      title:
        answer === "confirmed"
          ? "A 已确认周三免到岗"
          : answer === "required"
            ? "A 的排班与课程冲突"
            : "A 能否书面确认周三免到岗？",
      detail:
        answer === "confirmed"
          ? "已根据你的答复重新纳入 A。建议保留书面确认，并比较两份实习的项目产出。"
          : answer === "required"
            ? "已根据你的答复排除 A。周三课程是本次决策的硬约束。"
            : "请 A 的 HR 书面确认，随后核对 B 的三个固定到岗日。即使 B 只要求三天，也可能排到周三。",
      source: "学业协调顾问 · Offer 复核顾问",
      option: "A · 到岗安排",
      resolved: answer === "confirmed" || answer === "required",
    },
    {
      id: "b-schedule",
      label: "待核实",
      title: "B 的三个到岗日能固定避开周三吗？",
      detail: "请 B 的 HR 指明固定到岗日期，确认遇到项目排期变化时是否需要周三到岗。",
      source: "学业协调顾问",
      option: "B · 到岗安排",
    },
    {
      id: "conversion",
      label: "新增追问",
      title: "B 有正式留用名额和考核时间吗？",
      detail: "请 B 的 HR 确认本批次留用名额、考核人及公布时间，再判断转正对这个 Offer 的实际价值。",
      source: "实习转正顾问",
      option: "B · 留用机会",
    },
  ];
}

function Demo() {
  const [stage, setStage] = useState(0);
  const [answer, setAnswer] = useState("pending");
  const [saved, setSaved] = useState([]);
  const [notice, setNotice] = useState("");
  const titleRef = useRef(null);
  const startRef = useRef(null);
  const returnFocus = useRef(null);
  const running = stage > 0 && stage < 3;
  const findings = findingsFor(answer);
  const tracked = saved.map((id) => findings.find((item) => item.id === id));

  useEffect(() => {
    if (running) {
      const timer = window.setTimeout(() => setStage(stage + 1), stage === 1 ? 650 : 850);
      return () => window.clearTimeout(timer);
    }
    if (stage === 3 && returnFocus.current === "result") {
      returnFocus.current = null;
      titleRef.current?.focus();
    }
    if (stage === 0 && returnFocus.current === "start") {
      returnFocus.current = null;
      startRef.current?.focus();
    }
  }, [running, stage]);

  function start() {
    returnFocus.current = "result";
    setStage(1);
  }

  function reset() {
    returnFocus.current = "start";
    setStage(0);
    setAnswer("pending");
    setSaved([]);
    setNotice("已重置试用。");
  }

  function updateAnswer(id) {
    setAnswer(id);
    setNotice(recommendation[id][0]);
  }

  function toggleFinding(item) {
    const alreadySaved = saved.includes(item.id);
    setSaved((ids) => (alreadySaved ? ids.filter((id) => id !== item.id) : [...ids, item.id]));
    setNotice(alreadySaved ? `已从核实清单移除「${item.title}」` : `已加入「${item.option}」的核实清单。`);
  }

  return (
    <>
      <header className="topbar">
        <div className="frame topbar-inner">
          <a className="brand" href="http://127.0.0.1:5173/" aria-label="返回问径">
            <img className="logo" src={brandIcon} width="33" height="33" alt="" />
            问径
          </a>
          <span className="topbar-divider" />
          <span className="mode">专家会诊试用</span>
          <button className="quiet reset" type="button" onClick={reset} disabled={stage === 0}>
            <RotateCcw size={15} />
            重置试用
          </button>
        </div>
      </header>

      <main className="frame">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero-content">
            <span className="hero-label">
              <Users size={16} /> 多 Agent 决策演示
            </span>
            <h1 id="page-title">两份实习 Offer，怎么选？</h1>
            <p>明晚要答复。我每周三有课，希望实习能做出一项可写进简历的成果。</p>
          </div>
          <div className="hero-mark" aria-hidden="true">
            <Compass strokeWidth={0.75} />
          </div>
        </section>

        <div className="workspace">
          <div className="primary">
            <section className="panel decision" aria-labelledby="decision-title">
              <div className="section-title">
                <h2 id="decision-title">方案对照</h2>
                <span className="constraint">
                  <CalendarDays size={15} /> 周三课程不可调整
                </span>
              </div>
              <div className="offers">
                {options.map((option) => (
                  <article className="offer" key={option.id}>
                    <span className="offer-id">{option.id}</span>
                    <div>
                      <h3>{option.title}</h3>
                      <p>{option.description}</p>
                    </div>
                  </article>
                ))}
              </div>
              <details className="baseline">
                <summary>
                  <BookOpen size={15} /> 查看小径单独分析 <ChevronDown className="chevron" size={16} />
                </summary>
                <p>
                  当前优先考虑 B。它的时间更灵活，也有明确的项目产出机会。先向 A 确认周三是否到岗，向 B 确认转正承诺。
                </p>
              </details>
            </section>

            <section className="panel consultation" aria-labelledby="consultation-title">
              <div className="section-title">
                <h2 id="consultation-title">专家会诊</h2>
                {stage > 0 && (
                  <span className="consult-status">
                    {stage === 3 ? <Check size={14} /> : <span className="pulse" />}
                    {stage === 3 ? "会诊完成" : stage === 1 ? "专家分工评估中" : "复核关键分歧中"}
                  </span>
                )}
              </div>
              {stage < 3 && (
                <>
                  <p className="intro">请三位专家分别审查排班、留用和可能推翻当前建议的条件。</p>
                  <button
                    ref={startRef}
                    type="button"
                    className="button primary-button"
                    onClick={start}
                    disabled={running}
                  >
                    <Users size={17} />
                    {running ? "会诊进行中…" : "请专家核实"}
                    <ArrowRight size={17} />
                  </button>
                </>
              )}

              {stage === 3 && (
                <>
                  <div className="result">
                    <div className="result-label">
                      <ArrowDownRight size={16} /> {answer === "pending" ? "当前判断" : "根据答复更新"}
                    </div>
                    <h3 ref={titleRef} tabIndex={-1}>
                      {recommendation[answer][0]}
                    </h3>
                    <p>{recommendation[answer][1]}</p>
                  </div>
                  <div className="question">
                    <div className="question-label">
                      <CircleHelp size={16} /> 专家追问 · Offer 复核顾问
                    </div>
                    <h3>你拿到 A 关于周三到岗的书面回复了吗？</h3>
                    <div className="answer-options" role="group" aria-label="A 的排班确认情况">
                      {answers.map((choice) => (
                        <button
                          type="button"
                          key={choice.id}
                          className="button answer"
                          aria-pressed={answer === choice.id}
                          onClick={() => updateAnswer(choice.id)}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="findings">
                    {findings.map((item) => {
                      const isSaved = saved.includes(item.id);
                      return (
                        <article className="finding" key={item.id}>
                          <div>
                            <span className="finding-label">{item.resolved ? "已根据答复更新" : item.label}</span>
                            <h3>{item.title}</h3>
                            <p>{item.detail}</p>
                            <small>
                              {item.option} · {item.source}
                            </small>
                          </div>
                          {item.resolved ? (
                            <span className="resolved">
                              <Check size={15} /> 已核实
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="button action"
                              aria-pressed={isSaved}
                              onClick={() => toggleFinding(item)}
                            >
                              {isSaved ? <Check size={15} /> : <ClipboardList size={15} />}
                              {isSaved ? "已加入" : "加入待核实"}
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          </div>

          <aside className="sidebar" aria-label="本轮专家和核实清单">
            <section className="panel people">
              <div className="section-title">
                <h2>本轮专家</h2>
                <span className="count">3 人</span>
              </div>
              {experts.map(({ name, scope, icon: Icon, className, detail }, index) => (
                <article className="expert" key={name}>
                  <span className={`expert-icon ${className}`}>
                    <Icon size={18} />
                  </span>
                  <div>
                    <h3>{name}</h3>
                    <p>{scope}</p>
                    {stage === 3 ? (
                      <details>
                        <summary>
                          查看原始意见 <ChevronDown className="chevron" size={14} />
                        </summary>
                        <p>{detail}</p>
                      </details>
                    ) : (
                      running && (
                        <small>{stage === 2 ? (index === 2 ? "交叉复核中…" : "已完成独立分析") : "正在分析…"}</small>
                      )
                    )}
                  </div>
                </article>
              ))}
            </section>

            <section className="panel tracking">
              <div className="section-title">
                <h2>核实清单</h2>
                <span className="count">{tracked.length} 项</span>
              </div>
              {tracked.length === 0 ? (
                <p className="empty">从会诊结果加入核实项，按方案跟进。</p>
              ) : (
                <ul>
                  {tracked.map((item) => (
                    <li key={item.id}>
                      <span className="tracking-option">
                        {item.option} · {item.resolved ? "已核实" : "待核实"}
                      </span>
                      <p>{item.title}</p>
                      <button
                        type="button"
                        className="quiet"
                        aria-label={`移除${item.option}`}
                        onClick={() => toggleFinding(item)}
                      >
                        移除
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
        <footer className="footer">试用使用虚构案例和预设专家反馈。数据仅保留在当前页面，刷新即重置。</footer>
        <div className="visually-hidden" role="status">
          {running ? (stage === 1 ? "专家分工评估中" : "正在复核关键分歧") : notice}
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<Demo />);
