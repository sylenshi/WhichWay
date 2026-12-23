import mascotArt from "../assets/home-xiaojing-brand.webp";
import brandIcon from "../assets/whichway-symbol.png";
import "./xiaojing.css";

export function Xiaojing() {
  return (
    <span className="xiaojing" aria-hidden="true">
      <img src={mascotArt} alt="" width="360" height="276" draggable="false" />
      <img className="xiaojing-symbol" src={brandIcon} width="64" height="64" alt="" />
      <span className="xiaojing-eyelid" />
      <span className="xiaojing-eyelid" />
    </span>
  );
}
