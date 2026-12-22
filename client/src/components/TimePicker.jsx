import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DAY_CODES, DAY_PARTS, PERIOD_LIST } from "../lib/course";

const PARTS = Object.keys(DAY_PARTS);

/** @typedef {{ days: string[], parts: string[], slots: Set<string>, within: boolean }} TimeFilter */

/** @type {TimeFilter} */
export const ANY_TIME = { days: [], parts: [], slots: new Set(), within: false };

/** Every slot in the chosen days × parts of day; an empty side means "any". */
function expand(days, parts) {
  if (!days.length && !parts.length) return new Set();
  const periods = parts.length ? parts.flatMap((p) => DAY_PARTS[p]) : PERIOD_LIST.map((p) => p.code);
  return new Set((days.length ? days : DAY_CODES).flatMap((d) => periods.map((p) => d + p)));
}

/** @param {string[]} list @param {string} v */
const flip = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/**
 * Two ways to pick class times: tap a day and part of day, or drag over the
 * weekly grid for exact periods. Filters loaded results without a new request.
 *
 * @param {{ value: TimeFilter, onChange: (next: TimeFilter) => void }} props
 */
export function TimePicker({ value, onChange }) {
  const { t } = useTranslation();
  const [exact, setExact] = useState(false);
  /** Whether the current drag is filling or erasing; null when not dragging. */
  const paint = useRef(/** @type {boolean | null} */ (null));
  const latest = useRef(value);
  latest.current = value;

  const pick = (days, parts) => onChange({ ...value, days, parts, slots: expand(days, parts) });

  /** @param {string} slot @param {boolean} on */
  const setSlot = (slot, on) => {
    const v = latest.current;
    if (v.slots.has(slot) === on) return;
    const slots = new Set(v.slots);
    if (on) slots.add(slot);
    else slots.delete(slot);
    // Hand-picked periods no longer match the quick picks.
    latest.current = { ...v, days: [], parts: [], slots };
    onChange(latest.current);
  };
  /** Works for mouse, pen and touch: finds the cell under the pointer. */
  const slotAt = (e) => {
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-slot]");
    return cell && e.currentTarget.contains(cell) ? cell.dataset.slot : null;
  };
  const stop = () => (paint.current = null);

  return (
    <div className="panel">
      <div className="panel-row">
        <div className="chips" role="group" aria-label={t("search.time.days")}>
          {DAY_CODES.map((d) => (
            <button key={d} type="button" className="pick" aria-pressed={value.days.includes(d)} onClick={() => pick(flip(value.days, d), value.parts)}>
              {t(`days.${d}`)}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label={t("search.time.parts")}>
          {PARTS.map((p) => (
            <button key={p} type="button" className="pick" aria-pressed={value.parts.includes(p)} onClick={() => pick(value.days, flip(value.parts, p))}>
              {t(`search.time.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {exact && (
        <div className="week">
          <p className="week-hint">{t("search.time.dragHint")}</p>
          <div
            className="week-grid"
            role="group"
            aria-label={t("search.time.exact")}
            onPointerDown={(e) => {
              const slot = slotAt(e);
              if (!slot || e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              paint.current = !value.slots.has(slot);
              setSlot(slot, paint.current);
            }}
            onPointerMove={(e) => {
              if (paint.current === null) return;
              const slot = slotAt(e);
              if (slot) setSlot(slot, paint.current);
            }}
            onPointerUp={stop}
            onPointerCancel={stop}
          >
            <span />
            {DAY_CODES.map((d) => (
              <span key={d} className="week-day">
                {t(`days.${d}`)}
              </span>
            ))}
            {PERIOD_LIST.map((p) => [
              <span key={p.code} className="week-time">
                {p.start}
              </span>,
              ...DAY_CODES.map((d) => {
                const slot = d + p.code;
                return (
                  <button
                    key={slot}
                    type="button"
                    data-slot={slot}
                    className="week-slot"
                    aria-pressed={value.slots.has(slot)}
                    aria-label={`${t(`days.${d}`)} ${p.start}`}
                    // Pointer presses are handled above; detail 0 means keyboard or assistive tech.
                    onClick={(e) => e.detail === 0 && setSlot(slot, !value.slots.has(slot))}
                  />
                );
              }),
            ])}
          </div>
        </div>
      )}

      <div className="panel-foot">
        <button type="button" className="link-btn" aria-expanded={exact} onClick={() => setExact((v) => !v)}>
          {t(exact ? "search.time.hideExact" : "search.time.exact")}
        </button>
        {value.slots.size > 0 && (
          <label className="check">
            <input type="checkbox" checked={value.within} onChange={(e) => onChange({ ...value, within: e.target.checked })} />
            {t("search.time.within")}
          </label>
        )}
      </div>
    </div>
  );
}
