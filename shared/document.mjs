export const documentEndpoint = "/orchestrate/document";
export const documentFileLimit = 10 * 1024 * 1024;
export const documentTextLimit = 60_000;
export const documentContextLimit = 16_000;
export const documentNameLimit = 180;

export const documentTypes = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/plain",
  markdown: "text/plain",
  tex: "text/plain",
};

export function documentType(name) {
  const extension = name.toLowerCase().split(".").at(-1);
  return Object.hasOwn(documentTypes, extension) ? documentTypes[extension] : undefined;
}
