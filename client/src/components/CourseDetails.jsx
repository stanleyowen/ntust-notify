import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errorMessage } from "../lib/api";
import { dataLang } from "../lib/search";

/** Syllabus sections in reading order; empty ones are left out. */
const SECTIONS = ["objectives", "outline", "grading", "textbooks", "references", "notice", "competencies", "remarks"];
const TEACHING = ["lecture", "discussion", "caseStudy", "practice"];

/**
 * Everything about one course, loaded when its row is opened. Facts from the
 * search result show at once. All text is rendered as plain text, never HTML.
 *
 * @param {{ course: Record<string, any>, id: string }} props
 */
export function CourseDetails({ course, id }) {
  const { t, i18n } = useTranslation();
  const lang = dataLang(i18n);
  const [state, setState] = useState(/** @type {{ data?: any, error?: string }} */ ({}));
  const [attempt, setAttempt] = useState(0);
  const { Semester: semester, CourseNo: courseNo } = course;

  useEffect(() => {
    const ctrl = new AbortController();
    setState({});
    api(`/api/courses/${semester}/${courseNo}?lang=${lang}`, { signal: ctrl.signal })
      .then((r) => setState({ data: r.details }))
      .catch((err) => !ctrl.signal.aborted && setState({ error: errorMessage(err, t) }));
    return () => ctrl.abort();
  }, [semester, courseNo, lang, attempt, t]);

  const d = state.data;
  // NTUST fills 0 where it has no figure, as for NTU System courses.
  const limit = (n) => (!n ? null : n >= 9999 ? t("course.noCapShort") : String(n));
  const type = course.RequireOption === "R" ? t("course.required") : course.RequireOption === "E" ? t("course.elective") : null;
  const system = d && (d.limits.ntu || d.limits.ntnu || d.enrolled.system);

  const facts = [
    ["type", [type, d?.fullYear != null && t(d.fullYear ? "course.fullYear" : "course.halfYear")].filter(Boolean).join(" · ")],
    ["dimension", course.Dimension && t(`search.dimensions.${course.Dimension}`, { defaultValue: course.Dimension })],
    ["hours", d && (d.lectureHours > 0 || d.labHours > 0) && t("course.hours", { lecture: d.lectureHours ?? 0, lab: d.labHours ?? 0 })],
    ["periods", course.Node],
    ["location", [...new Set(String(course.ClassRoomNo ?? "").split(/\s*[、,]\s*/))].filter(Boolean).join(", ")],
    ["enrolled", String(d?.enrolled.ntust ?? course.ChooseStudent ?? "")],
    ["limitPre", d && limit(d.limits.preregistration)],
    ["limitAddDrop", d && limit(d.limits.addDrop)],
    ["system", system ? t("course.systemSeats", { enrolled: d.enrolled.system ?? 0, ntu: d.limits.ntu ?? 0, ntnu: d.limits.ntnu ?? 0 }) : null],
    ["prerequisites", d?.prerequisites],
    ["notes", course.Contents],
  ].filter(([, v]) => v);

  const teaching = d
    ? [...TEACHING.filter((k) => d.teaching[k] > 0).map((k) => `${t(`course.teaching.${k}`)} ${d.teaching[k]}%`), d.teaching.other].filter(Boolean).join("\n")
    : "";
  const sections = d ? [...SECTIONS.map((k) => [k, d[k]]), ["teaching", teaching]].filter(([, v]) => v) : [];

  return (
    <div className="result-details" id={id}>
      <dl className="detail-facts">
        {facts.map(([k, v]) => (
          <div key={k} className={k === "notes" || k === "prerequisites" ? "is-wide" : undefined}>
            <dt>{t(`course.detail.${k}`)}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {d?.website && (
          <div className="is-wide">
            <dt>{t("course.detail.website")}</dt>
            <dd>
              <a href={d.website} target="_blank" rel="noopener noreferrer nofollow">
                {d.website}
              </a>
            </dd>
          </div>
        )}
      </dl>

      <div aria-live="polite">
        {!d && !state.error && (
          <p className="details-status">
            <span className="spinner spinner-sm" aria-hidden="true" />
            {t("course.detailsLoading")}
          </p>
        )}
        {state.error && (
          <p className="details-status">
            {state.error}
            <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
              {t("common.retry")}
            </button>
          </p>
        )}
        {d && sections.length === 0 && <p className="details-status">{t("course.noSyllabus")}</p>}
      </div>

      {sections.length > 0 && (
        <div className="syllabus">
          {sections.map(([k, v], i) => (
            <details key={k} open={i === 0}>
              <summary>{t(`course.detail.${k}`)}</summary>
              <p>{v}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
