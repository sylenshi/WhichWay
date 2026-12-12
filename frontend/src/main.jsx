import { createRoot } from "react-dom/client";
import "./styles/index.css";

const root = createRoot(document.getElementById("root"));
const { LocalAccountDevelopment } = await import("./pages/LocalAccountDevelopment.jsx");
root.render(<LocalAccountDevelopment />);
