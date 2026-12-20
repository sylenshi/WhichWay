// 账户头像：一条「径」配一个色系绘成的符号，呼应品牌符号里的路径；自选结果以「色系-径」保存在账号上。
const tones = [
  { id: "blue", label: "蓝", from: "#e8f1fe", to: "#dbe8fd", stroke: ["#4f9cf5", "#2563eb"] },
  { id: "violet", label: "紫", from: "#efebfc", to: "#e2daf9", stroke: ["#9b7cf5", "#6d3fe0"] },
  { id: "indigo", label: "靛", from: "#e9edfd", to: "#dde3fb", stroke: ["#6a86f5", "#3b4fd8"] },
  { id: "teal", label: "青", from: "#e3f5f4", to: "#d2eeec", stroke: ["#2fc4b2", "#0f8579"] },
  { id: "coral", label: "珊瑚", from: "#fdece8", to: "#fbdcd5", stroke: ["#fb9270", "#dd5a3a"] },
  { id: "amber", label: "琥珀", from: "#fff4dc", to: "#fce8bf", stroke: ["#f7bc47", "#c9790f"] },
  { id: "rose", label: "玫", from: "#fdebf3", to: "#f9dbe9", stroke: ["#f473a8", "#c22e6b"] },
  { id: "green", label: "绿", from: "#e9f5e6", to: "#d9eed4", stroke: ["#5fc07a", "#2e7d4f"] },
];
const paths = [
  { id: "turn", label: "拐角", d: ["M20 52V34c0-6 4-10 10-10h18"] },
  { id: "winding", label: "曲径", d: ["M22 54C22 42 42 44 42 32C42 20 22 22 22 10"] },
  { id: "fork", label: "分岔", d: ["M16 52C16 18 48 18 48 52", "M32 26V10"] },
  { id: "steps", label: "台阶", d: ["M14 46h14V32h14V18h10"] },
  { id: "junction", label: "三岔", d: ["M32 54V34", "M32 34L16 16", "M32 34L48 16"] },
  { id: "loop", label: "环线", d: ["M32 14a18 18 0 1 0 18 18h4"] },
  { id: "hook", label: "回勾", d: ["M20 50V28c0-8 5-13 12-13s12 5 12 12-5 11-11 11h-7"] },
  { id: "wave", label: "波浪", d: ["M12 40c7-16 13-16 20 0s13 16 20 0"] },
];

export const avatarId = ({ tone, path }) => `${tone.id}-${path.id}`;
// 可选头像按「每行一条径、每列一个色系」排列。
export const avatarChoices = paths.flatMap((path) =>
  tones.map((tone) => ({ id: avatarId({ tone, path }), tone, path })),
);

// 所有账号共用的默认头像：紫色环线。
export const defaultAvatarId = "violet-loop";

// 自选头像无效或尚未选择时，回落到默认头像。
export function accountAvatar(avatar) {
  const chosen = avatarChoices.find(({ id }) => id === avatar);
  return chosen || accountAvatar(defaultAvatarId);
}
