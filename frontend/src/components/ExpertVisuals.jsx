import originalPortraits from "../assets/expert-illustrations.jpg";
import portraits16To40 from "../assets/expert-portraits-16-40.jpg";
import portraits41To56 from "../assets/expert-portraits-41-56.jpg";

const portraitSheets = [
  { image: portraits41To56, first: 41, columns: 4 },
  { image: portraits16To40, first: 16, columns: 5 },
  { image: originalPortraits, first: 0, columns: 4 },
];

export function ExpertAvatar({ expert, compact = false }) {
  const { image, first, columns } = portraitSheets.find(({ first }) => expert.art >= first);
  const index = expert.art - first;
  const step = 100 / (columns - 1);
  return (
    <span
      className={`expert-avatar${compact ? " is-compact" : ""}`}
      aria-hidden="true"
      style={{
        backgroundImage: `url(${image})`,
        backgroundSize: `${100 * columns}% ${100 * columns}%`,
        backgroundPosition: `${(index % columns) * step}% ${Math.floor(index / columns) * step}%`,
      }}
    />
  );
}

export { UserRoundCheck as ExpertIcon } from "lucide-react";
