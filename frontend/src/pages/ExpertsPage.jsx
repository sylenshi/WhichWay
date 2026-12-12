import { useEffect, useRef, useState } from "react";
import { toast } from "@heroui/react";
import { ChevronLeft, ChevronRight, Plus, Search, UsersRound, X } from "lucide-react";
import {
  expertCategories,
  experts,
  getIndividualExpert,
  parseSavedExpertNames,
  SAVED_EXPERTS_KEY,
} from "../../../shared/experts.mjs";
import { ExpertAvatar, ExpertIcon } from "../components/ExpertVisuals.jsx";
import scenarioIllustrations from "../assets/decision-scenario-illustrations.jpg";
import "./experts-page.css";

const decisionScenarios = [
  {
    name: "升学去向",
    tint: "lavender",
    art: 0,
    questions: [
      ["读研还是直接就业", "我在考虑读研还是直接就业，想结合自己的职业目标、时间和预算做个比较。"],
      ["港新留学怎么选", "我在比较香港和新加坡的升学机会，想梳理专业方向、总成本和毕业去向。"],
      ["院校和专业怎么定", "我有几个院校和专业备选，想判断哪些更符合我的背景与长期方向。"],
    ],
  },
  {
    name: "职业方向",
    tint: "sage",
    art: 1,
    questions: [
      ["产品、运营还是技术", "我在产品、运营和技术方向之间犹豫，想结合我的经历和兴趣看看哪条更适合。"],
      ["要不要换行业", "我在考虑是否换行业，想了解转行成本、可迁移的能力和可以先试的路径。"],
      ["第一份工作看什么", "我想给第一份工作定一些取舍标准，看看成长、带教、薪资和稳定性怎么权衡。"],
    ],
  },
  {
    name: "实习取舍",
    tint: "blue",
    art: 2,
    questions: [
      ["要不要接这份实习", "我拿到一份实习机会，想衡量项目内容、投入时间和对学业或求职的影响。"],
      ["继续实习还是离开", "我在考虑继续目前的实习还是离开，想梳理接下来还能学到什么，以及离开的代价。"],
      ["实习和上课怎么兼顾", "实习时间可能和课程冲突，我想看看哪些安排能调整，哪些条件需要提前确认。"],
    ],
  },
  {
    name: "Offer 比较",
    tint: "peach",
    art: 3,
    questions: [
      ["两个 Offer 选哪个", "我有两个 Offer，想比较岗位内容、团队、发展空间和总薪酬。"],
      ["薪资和成长怎么权衡", "我在薪资更高和成长空间更大的岗位之间犹豫，想厘清哪些差异对我更重要。"],
      ["要不要等另一个 Offer", "手上的 Offer 有回复期限，我还在等另一家，想判断如何处理时间差和风险。"],
    ],
  },
  {
    name: "学习与时间",
    tint: "periwinkle",
    art: 5,
    questions: [
      ["先补哪项技能", "我有几项想补的技能，想结合目标岗位和能投入的时间确定优先级。"],
      ["考证还是做项目", "我在考虑先考证还是先做项目，想比较它们对我下一阶段目标的帮助。"],
      ["课业、求职怎么排优先级", "最近课业和求职任务撞在一起，想把截止时间、必要投入和可以延后的事项理清楚。"],
    ],
  },
];

const teamStorageKey = SAVED_EXPERTS_KEY;
const readTeamNames = parseSavedExpertNames;

export function DecisionScenarioCarousel({ onStart }) {
  const trackRef = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  useEffect(() => {
    const track = trackRef.current;
    const update = () => {
      setEdges({
        start: track.scrollLeft <= 2,
        end: track.scrollLeft + track.clientWidth >= track.scrollWidth - 2,
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(track);
    track.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", update);
    };
  }, []);

  const scroll = (direction) => {
    const track = trackRef.current;
    const cards = track.children;
    const step = cards[1].offsetLeft - cards[0].offsetLeft;
    track.scrollBy({
      left: direction * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <section className="expert-carousel" aria-label="决策场景">
      <div className="expert-carousel-track" ref={trackRef}>
        {decisionScenarios.map((theme) => (
          <article key={theme.name} className="expert-theme">
            <div className={`expert-theme-cover expert-theme-${theme.tint}`}>
              <h2>{theme.name}</h2>
              <span
                className="expert-theme-art"
                aria-hidden="true"
                style={{
                  backgroundImage: `url(${scenarioIllustrations})`,
                  backgroundPosition: `${(theme.art % 3) * 50}% ${Math.floor(theme.art / 3) * 100}%`,
                }}
              />
            </div>
            <ul>
              {theme.questions.map(([label, prompt]) => (
                <li key={label}>
                  <button type="button" onClick={() => onStart(prompt)}>
                    {label}
                    <ChevronRight size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {!edges.start && (
        <button
          type="button"
          className="expert-carousel-arrow is-prev"
          aria-label="向左查看更多决策场景"
          onClick={() => scroll(-1)}
        >
          <ChevronLeft size={16} />
        </button>
      )}
      {!edges.end && (
        <button
          type="button"
          className="expert-carousel-arrow is-next"
          aria-label="向右查看更多决策场景"
          onClick={() => scroll(1)}
        >
          <ChevronRight size={16} />
        </button>
      )}
    </section>
  );
}

function ExpertTags({ tags }) {
  return (
    <div className="expert-tags">
      {tags.map((tag) => (
        <span key={tag}>{tag}</span>
      ))}
    </div>
  );
}

function ExpertDetails({ entry, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog expert-details"
      aria-labelledby="expert-details-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <ExpertAvatar expert={entry} />
        <h2 id="expert-details-title">{entry.name}</h2>
        <button type="button" className="account-bell" aria-label="关闭专家详情" autoFocus onClick={onClose}>
          <X size={17} />
        </button>
      </header>
      <p>{entry.description}</p>
      <ExpertTags tags={entry.tags} />
      {entry.kernel && (
        <div className="expert-kernel-summary">
          <div>
            <strong>核心视角</strong>
            <p>{entry.kernel.perspective}</p>
          </div>
          <div>
            <strong>关注维度</strong>
            <ul>
              {entry.kernel.focusCriteria.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <strong>常查盲区</strong>
            <ul>
              {entry.kernel.blindSpots.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <strong>核验重点</strong>
            <p>{entry.kernel.verificationFocus}</p>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function ExpertsPage({ onStartDecision, accountTeam, onAccountTeamChange }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [showTeam, setShowTeam] = useState(false);
  const [detail, setDetail] = useState(null);
  const teamTabRef = useRef(null);
  const plazaTabRef = useRef(null);
  const [browserTeam, setTeamNames] = useState(() => {
    if (accountTeam) return [];
    try {
      return readTeamNames(localStorage.getItem(teamStorageKey));
    } catch {
      return [];
    }
  });

  const usingAccountTeam = Array.isArray(accountTeam);
  const teamNames = usingAccountTeam ? accountTeam : browserTeam;

  useEffect(() => {
    if (usingAccountTeam) return;
    const syncTeam = (event) => {
      if (event.storageArea === localStorage && (event.key === teamStorageKey || event.key === null)) {
        setTeamNames(readTeamNames(event.newValue));
      }
    };
    window.addEventListener("storage", syncTeam);
    return () => window.removeEventListener("storage", syncTeam);
  }, [usingAccountTeam]);

  const changeMembership = (name) => {
    try {
      const names = usingAccountTeam ? teamNames : readTeamNames(localStorage.getItem(teamStorageKey));
      const remaining = names.filter((member) => member !== name);
      const next = showTeam ? remaining : [name, ...remaining];
      if (usingAccountTeam) onAccountTeamChange(next);
      else {
        localStorage.setItem(teamStorageKey, JSON.stringify(next));
        setTeamNames(next);
      }
      const activeTab = showTeam ? teamTabRef : plazaTabRef;
      activeTab.current?.focus({ preventScroll: true });
    } catch {
      toast.danger("专家团保存失败，请检查浏览器存储设置");
    }
  };
  const term = query.trim().toLowerCase();
  const pool = showTeam ? teamNames.map(getIndividualExpert) : experts.filter(({ name }) => !teamNames.includes(name));
  const entries = pool.filter(
    (entry) =>
      (!category || entry.category === category) &&
      (!term ||
        [entry.name, entry.category, entry.description, ...entry.tags].some((text) =>
          text.toLowerCase().includes(term),
        )),
  );
  const membershipAction = showTeam ? "移出专家团" : "加入专家团";

  return (
    <section className="experts-page" aria-labelledby="experts-page-title">
      <header className="experts-header">
        <h1 id="experts-page-title">
          <ExpertIcon size={20} />
          专家团队
        </h1>
      </header>
      <DecisionScenarioCarousel onStart={onStartDecision} />
      <section className="expert-directory" aria-label="专家目录">
        <div className="expert-directories" role="group" aria-label="专家视图">
          <button type="button" ref={teamTabRef} aria-pressed={showTeam} onClick={() => setShowTeam(true)}>
            我的专家团
          </button>
          <button type="button" ref={plazaTabRef} aria-pressed={!showTeam} onClick={() => setShowTeam(false)}>
            专家广场
          </button>
        </div>
        <div className="expert-filters">
          <label className="expert-search">
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="搜索专家"
              placeholder="搜索专家"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="expert-category-filter" role="group" aria-label="按需求筛选专家">
            <button type="button" aria-pressed={!category} onClick={() => setCategory("")}>
              全部
            </button>
            {expertCategories.map((name) => (
              <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        {entries.length ? (
          <div className="expert-grid">
            {entries.map((entry) => (
              <article className="expert-card" key={entry.name}>
                <button
                  type="button"
                  className="expert-card-profile"
                  aria-label={`查看${entry.name}`}
                  aria-description={entry.category}
                  onClick={() => setDetail(entry)}
                >
                  <ExpertAvatar expert={entry} />
                  <span className="expert-card-copy">
                    <strong>{entry.name}</strong>
                    <span className="expert-category">{entry.category}</span>
                  </span>
                </button>
                <p className="expert-card-description">{entry.description}</p>
                <ExpertTags tags={entry.tags} />
                <div className="expert-card-actions">
                  <button
                    type="button"
                    className="expert-team-action"
                    aria-label={`${membershipAction}：${entry.name}`}
                    onClick={() => changeMembership(entry.name)}
                  >
                    {!showTeam && <Plus size={13} aria-hidden="true" />}
                    {membershipAction}
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : !pool.length ? (
          <div className="expert-empty expert-empty-state">
            <span className="expert-empty-icon" aria-hidden="true">
              <UsersRound size={24} strokeWidth={1.6} />
            </span>
            <div role="status">
              <h2>{showTeam ? "你的专家团还没有成员" : "广场里的专家都已加入"}</h2>
              {showTeam && <p>在专家卡片上点「加入专家团」，即可添加成员。</p>}
            </div>
            <button
              type="button"
              className="expert-directory-action"
              onClick={() => {
                setShowTeam(!showTeam);
                const nextTab = showTeam ? plazaTabRef : teamTabRef;
                nextTab.current?.focus();
              }}
            >
              {showTeam ? "去专家广场" : "查看我的专家团"}
            </button>
          </div>
        ) : (
          <p className="expert-empty" role="status">
            没有找到匹配的专家
          </p>
        )}
      </section>
      {detail && <ExpertDetails entry={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
