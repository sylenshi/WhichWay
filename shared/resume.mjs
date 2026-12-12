export const resumeEndpoint = "/orchestrate/resume";
export const resumeFileLimit = 10 * 1024 * 1024;
export const resumeTextLimit = 60_000;
export const resumePdfType = "application/pdf";
export const resumeDocxType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const resumeSections = ["身份", "职业", "项目"];
export const resumeFileTooLargeMessage = "简历文件不能超过 10 MB。";
export const resumeTextTooLongMessage = "简历文字超过 60,000 字符，请精简后再试。";
