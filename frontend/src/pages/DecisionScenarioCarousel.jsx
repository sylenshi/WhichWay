import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Compass } from "lucide-react";
import scenarioIllustrations from "../assets/decision-scenario-illustrations.jpg";
import "./scenario-carousel.css";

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
    <section className="home-section scenario-carousel" aria-labelledby="home-scenes-title">
      <div className="home-section-head">
        <h2 id="home-scenes-title">
          <Compass size={21} aria-hidden="true" />
          从这些场景开始
        </h2>
        <span className="home-muted">选个问题，试着聊聊</span>
        {!(edges.start && edges.end) && (
          <div className="scenario-controls">
            <button type="button" disabled={edges.start} aria-label="向左查看更多决策场景" onClick={() => scroll(-1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" disabled={edges.end} aria-label="向右查看更多决策场景" onClick={() => scroll(1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div className="scenario-carousel-track" ref={trackRef}>
        {decisionScenarios.map((theme) => (
          <article key={theme.name} className={`scenario-card scenario-card-${theme.tint}`}>
            <div className="scenario-card-cover">
              <h3>{theme.name}</h3>
              <span
                className="scenario-card-art"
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
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
