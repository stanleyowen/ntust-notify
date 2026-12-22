import { memo, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { enrollment, scheduleBlocks } from "../lib/course";
import { CourseDetails } from "./CourseDetails";
import { Icon } from "./Icon";

/** "44 left" plus a thin fill bar; the exact count is in the details. */
function Seats({ course }) {
  const { t } = useTranslation();
  const e = enrollment(course);
  if (!e.known) return <span className="seat-note">{t(e.unlimited ? "course.noCapShort" : "course.unknownShort")}</span>;
  const tone = e.full ? "full" : e.remaining <= 3 ? "low" : "open";
  return (
    <span className={`seats seats-${tone}`}>
      <span className="seats-head">{e.full ? t("course.full") : t("course.left", { count: e.remaining })}</span>
      <span className="meter" aria-hidden="true">
        <span className="meter-fill" style={{ width: `${e.pct}%` }} />
      </span>
    </span>
  );
}

/**
 * One search result: what you need to decide at a glance, the rest on demand.
 * All upstream text is rendered as React text nodes, never as HTML.
 *
 * @param {{
 *   course: Record<string, any>,
 *   watched: boolean,
 *   pending: boolean,
 *   onWatch: (course: Record<string, any>) => void,
 *   onUnwatch: (courseNo: string) => void,
 * }} props
 */
function CourseResultImpl({ course, watched, pending, onWatch, onUnwatch }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const name = course.CourseName || course.CourseNo;
  const blocks = scheduleBlocks(course.Node);

  return (
    <li className={`result ${open ? "is-open" : ""}`}>
      <div className="result-main">
        <h3 className="result-name">
          {/* Stretched over the row by CSS, so the whole row is the target. */}
          <button type="button" className="result-toggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen((v) => !v)}>
            {name}
          </button>
        </h3>
        <p className="result-sub">
          <span className="mono">{course.CourseNo}</span>
          {course.CourseTeacher && <span>{course.CourseTeacher}</span>}
          {course.CreditPoint && <span>{t("course.credits", { count: Number(course.CreditPoint) || 0 })}</span>}
        </p>
      </div>

      <div className="result-time">
        {blocks.length === 0
          ? t("course.noSchedule")
          : blocks.map((b) => (
              <span key={`${b.day}${b.start}`}>
                <b>{t(`days.${b.day}`)}</b> {b.start}–{b.end}
              </span>
            ))}
      </div>

      <div className="result-seats">
        <Seats course={course} />
      </div>

      <button
        type="button"
        className={`btn btn-sm btn-watch ${watched ? "is-watching" : ""}`}
        aria-pressed={watched}
        aria-label={watched ? t("course.unwatchLabel", { name }) : t("course.watchLabel", { name })}
        disabled={pending}
        onClick={() => (watched ? onUnwatch(course.CourseNo) : onWatch(course))}
      >
        {pending ? <span className="spinner spinner-sm" aria-hidden="true" /> : <Icon name={watched ? "check" : "star"} size={15} />}
        {watched ? t("course.watching") : t("course.watch")}
      </button>

      <Icon name="chevronDown" size={16} className="result-chevron" />

      {open && <CourseDetails course={course} id={detailsId} />}
    </li>
  );
}

export const CourseResult = memo(CourseResultImpl);
