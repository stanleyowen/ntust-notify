import { enrollment } from "./course";

/**
 * One CSV cell. Text starting with = + - @ (or a control character) would run
 * as a formula when the file is opened in Excel, so it's prefixed with a quote.
 *
 * @param {unknown} value
 */
function cell(value) {
  let s = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Downloads courses as a CSV that Excel opens directly (UTF-8 with BOM).
 *
 * @param {Record<string, any>[]} courses
 * @param {string} filename
 * @param {(key: string) => string} t
 */
export function downloadCsv(courses, filename, t) {
  const cols = ["courseNo", "dimension", "courseName", "credits", "require", "teacher", "enrolled", "limit", "time", "location", "notes"];
  const rows = courses.map((c) => {
    const e = enrollment(c);
    return [c.CourseNo, c.Dimension, c.CourseName, c.CreditPoint, c.RequireOption, c.CourseTeacher, e.enrolled, e.unlimited ? t("course.noCap") : e.limit, c.Node, c.ClassRoomNo, c.Contents];
  });
  const csv = [cols.map((k) => t(`csv.${k}`)), ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
