import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { CATEGORIES, CATEGORY_KEYS, dataLang, KEYWORD_MAX, NEEDS_KEYWORD, OPTIONS } from "../lib/search";
import { Icon } from "./Icon";
import { TimePicker } from "./TimePicker";

/** Shown in the Filters panel; the others sit beside the search box. */
const PANEL_FILTERS = ["level", "campus", "option"];

/**
 * Category tabs, one search box, and two on-demand panels (time, filters).
 *
 * @param {{
 *   query: import("../lib/search").Query,
 *   loading: boolean,
 *   errorId: string | undefined,
 *   inputRef: import("react").RefObject<HTMLInputElement | null>,
 *   time: import("./TimePicker").TimeFilter,
 *   onTime: (next: import("./TimePicker").TimeFilter) => void,
 *   onChange: (patch: Partial<import("../lib/search").Query>) => void,
 *   onCategory: (category: import("../lib/search").Query["category"]) => void,
 *   onSubmit: () => void,
 *   onClear: () => void,
 * }} props
 */
export function SearchForm({ query, loading, errorId, inputRef, time, onTime, onChange, onCategory, onSubmit, onClear }) {
  const { t, i18n } = useTranslation();
  const lang = dataLang(i18n);
  const panelId = useId();
  const [panel, setPanel] = useState(/** @type {"time" | "filters" | null} */ (null));
  const [colleges, setColleges] = useState(/** @type {any[] | null} */ (null));
  const [collegesFailed, setCollegesFailed] = useState(false);

  const controls = CATEGORIES[query.category];
  const panelFilters = PANEL_FILTERS.filter((f) => controls.includes(f));
  const hasFilters = panelFilters.length > 0 || controls.includes("ntustOnly");
  const filterCount = panelFilters.filter((f) => query[f]).length + (controls.includes("ntustOnly") && query.ntustOnly ? 1 : 0);
  const open = panel === "filters" && !hasFilters ? null : panel;

  // Only fetched once someone opens the department tab.
  const needColleges = query.category === "department" && colleges === null;
  useEffect(() => {
    if (!needColleges) return;
    const ctrl = new AbortController();
    setCollegesFailed(false);
    api("/api/departments", { auth: false, signal: ctrl.signal })
      .then((d) => setColleges(Array.isArray(d.colleges) ? d.colleges : []))
      .catch(() => !ctrl.signal.aborted && setCollegesFailed(true));
    return () => ctrl.abort();
  }, [needColleges]);

  const panelButton = (key, icon, count) => (
    <button
      type="button"
      className={`btn btn-ghost ${count ? "has-value" : ""}`}
      aria-expanded={open === key}
      aria-controls={panelId}
      onClick={() => setPanel(open === key ? null : key)}
    >
      <Icon name={icon} size={16} />
      {t(`search.${key}Button`)}
      {typeof count === "number" && count > 0 && <span className="count-badge">{count}</span>}
    </button>
  );

  return (
    <form
      className="card search-card"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="cat-tabs" role="group" aria-label={t("search.categoryLabel")}>
        {CATEGORY_KEYS.map((c) => (
          <button key={c} type="button" className="cat-tab" aria-pressed={query.category === c} onClick={() => onCategory(c)}>
            {t(`search.category.${c}`)}
          </button>
        ))}
      </div>

      <div className="searchbar">
        <div className="searchbar-main">
          {query.category === "department" && (
            <span className="select-wrap">
              <select aria-label={t("search.department")} value={query.department} onChange={(e) => onChange({ department: e.target.value })}>
                <option value="">{t(collegesFailed ? "search.departmentFailed" : colleges ? "search.departmentPick" : "search.departmentLoading")}</option>
                {/* Keep a recent search's department selectable while the list loads. */}
                {!colleges && query.department && <option value={query.department}>{query.department}</option>}
                {colleges?.map((c) => (
                  <optgroup key={c.zh} label={c[lang] || c.zh}>
                    {c.departments.map((d) => (
                      <option key={`${d.code}-${d.zh}`} value={d.code}>
                        {/* "Department of" on every row only hides the useful part. */}
                        {d.code} · {(d[lang] || d.zh).replace(/^(Graduate Institute|Department) of\s+/, "")}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <Icon name="chevronDown" size={16} className="select-chevron" />
            </span>
          )}
          {query.category === "general" && (
            <span className="select-wrap">
              <select aria-label={t("search.dimension")} value={query.dimension} onChange={(e) => onChange({ dimension: e.target.value })}>
                <option value="">{t("search.dimensionAny")}</option>
                {OPTIONS.dimension.map((v) => (
                  <option key={v} value={v}>
                    {t(`search.dimensions.${v}`)}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" size={16} className="select-chevron" />
            </span>
          )}
          <div className="searchbox">
            <Icon name="search" size={18} className="searchbox-icon" />
            <input
              ref={inputRef}
              className="input"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={KEYWORD_MAX}
              value={query.keyword}
              aria-label={t("search.keyword")}
              placeholder={t("search.keyword")}
              onChange={(e) => onChange({ keyword: e.target.value })}
              aria-invalid={Boolean(errorId) || undefined}
              aria-describedby={errorId}
            />
          </div>
          {NEEDS_KEYWORD.has(query.category) && (
            // Not disabled while loading: that would make Enter do nothing.
            <button type="submit" className="btn btn-primary" aria-busy={loading}>
              {loading && <span className="spinner spinner-sm" aria-hidden="true" />}
              {t("search.submit")}
            </button>
          )}
        </div>

        <div className="searchbar-tools">
          {panelButton("time", "clock", time.slots.size > 0)}
          {hasFilters && panelButton("filters", "sliders", filterCount)}
          {(filterCount > 0 || time.slots.size > 0) && (
            <button type="button" className="link-btn" onClick={onClear}>
              {t("search.clear")}
            </button>
          )}
        </div>

        {open && (
          <div id={panelId}>
            {open === "time" ? (
              <TimePicker value={time} onChange={onTime} />
            ) : (
              <div className="panel">
                {panelFilters.map((f) => (
                  <div key={f} className="filter-row" role="group" aria-label={t(`search.${f}`)}>
                    <span className="filter-label">{t(`search.${f}`)}</span>
                    <div className="chips">
                      {OPTIONS[f].map((v) => (
                        <button key={v} type="button" className="pick" aria-pressed={query[f] === v} onClick={() => onChange({ [f]: query[f] === v ? "" : v })}>
                          {t(`search.choices.${v}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {controls.includes("ntustOnly") && (
                  <label className="check">
                    <input type="checkbox" checked={query.ntustOnly} onChange={(e) => onChange({ ntustOnly: e.target.checked })} />
                    {t("search.ntustOnly")}
                  </label>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
