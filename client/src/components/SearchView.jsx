import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "../context/AccountContext";
import { useToast } from "../context/ToastContext";
import { api, errorMessage } from "../lib/api";
import { isFull, matchesSlots } from "../lib/course";
import { downloadCsv } from "../lib/csv";
import {
  cleanQuery,
  dataLang,
  EMPTY_FILTERS,
  matchesKeyword,
  NEEDS_KEYWORD,
  queryError,
  queryKey,
  readRecent,
  semesterLabel,
} from "../lib/search";
import { load, save } from "../lib/storage";
import { CourseResult } from "./CourseResult";
import { EmptyState } from "./EmptyState";
import { Icon } from "./Icon";
import { SearchForm } from "./SearchForm";
import { ANY_TIME } from "./TimePicker";

/** Shown until (or if) the live semester list loads. */
const FALLBACK_SEMESTERS = [
  { Semester: "1151", EngSemester: "2026 Fall" },
  { Semester: "114H", EngSemester: "2026 Summer" },
  { Semester: "1142", EngSemester: "2026 Spring" },
  { Semester: "1141", EngSemester: "2025 Fall" },
];

const RECENT_KEY = "ntust-recent-searches";
const SEMESTER_KEY = "ntust-semester";

/** Skeleton rows while results load. */
function ResultSkeleton() {
  return (
    <ul className="results" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} className="result result-skeleton">
          <div className="result-main">
            <span className="sk sk-title" />
            <span className="sk sk-line sk-short" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SearchView() {
  const { t, i18n } = useTranslation();
  const lang = dataLang(i18n);
  const toast = useToast();
  const { watch, unwatch, watchedSet, pending, hasChannel, enableEmail, emailAvailable } = useAccount();
  const errorId = useId();
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const abortRef = useRef(/** @type {AbortController | null} */ (null));
  const firstWatchPrompted = useRef(false);

  const [semesters, setSemesters] = useState(FALLBACK_SEMESTERS);
  const [semester, setSemester] = useState(() => load(SEMESTER_KEY, null) ?? FALLBACK_SEMESTERS[0].Semester);
  const [form, setForm] = useState({ ...EMPTY_FILTERS, category: "all" });
  const [time, setTime] = useState(ANY_TIME);
  const [results, setResults] = useState(/** @type {Record<string, any>[] | null} */ (null));
  const [resultLang, setResultLang] = useState(lang);
  const [fetchedAt, setFetchedAt] = useState(/** @type {number | null} */ (null));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [canRetry, setCanRetry] = useState(false);
  const [filter, setFilter] = useState(/** @type {"all" | "open" | "full"} */ ("all"));
  const [recent, setRecent] = useState(() => readRecent(load(RECENT_KEY, [])));
  const [lastQuery, setLastQuery] = useState(/** @type {import("../lib/search").Query | null} */ (null));

  // Live semester list; default to the newest one unless the user picked one.
  useEffect(() => {
    const ctrl = new AbortController();
    api("/api/semesters", { auth: false, signal: ctrl.signal })
      .then(({ semesters: list }) => {
        if (!Array.isArray(list) || list.length === 0) return;
        setSemesters(list);
        const saved = load(SEMESTER_KEY, null);
        setSemester(list.some((x) => x.Semester === saved) ? saved : list[0].Semester);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const runSearch = useCallback(
    async (/** @type {import("../lib/search").Query} */ query) => {
      const clean = cleanQuery(query);
      const problem = queryError(clean);
      if (problem) {
        setError(t(`errors.${problem}`));
        setCanRetry(false);
        inputRef.current?.focus();
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setLoading(true);
      setError(null);
      setFilter("all");
      try {
        const data = await api("/api/courses", { method: "POST", body: { ...clean, lang }, signal: ctrl.signal });
        setResults(data.results);
        setResultLang(data.lang ?? "zh");
        setFetchedAt(data.fetchedAt);
        setLastQuery(query);
        // Opening a tab isn't a search worth remembering.
        if (!clean.department && !clean.keyword) return;
        setRecent((prev) => {
          const next = [clean, ...prev.filter((r) => queryKey(r) !== queryKey(clean))].slice(0, 6);
          save(RECENT_KEY, next);
          return next;
        });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setError(errorMessage(err, t));
        setCanRetry(true);
      } finally {
        if (abortRef.current === ctrl) setLoading(false);
      }
    },
    [t, lang],
  );

  // Switching the interface language reloads what's on screen in that language.
  const shownLang = useRef(lang);
  useEffect(() => {
    if (shownLang.current === lang) return;
    shownLang.current = lang;
    if (lastQuery && results !== null) runSearch(lastQuery);
  }, [lang, lastQuery, results, runSearch]);

  /** @param {Partial<import("../lib/search").Query>} patch */
  function onChange({ semester: nextSemester, ...patch }) {
    if (nextSemester) chooseSemester(nextSemester);
    const next = { ...form, ...patch };
    setForm(next);
    setError(null);
    // Filters apply right away; typing waits for Search (or filters what's
    // already loaded). Picking a department also starts the first search.
    const typed = "keyword" in patch;
    const query = { ...next, semester: nextSemester ?? semester };
    if (!typed && (results !== null || patch.department) && !queryError(cleanQuery(query))) runSearch(query);
  }

  /** @param {import("../lib/search").Query["category"]} category */
  function onCategory(category) {
    if (category === form.category) return;
    const next = { ...EMPTY_FILTERS, category };
    setForm(next);
    abortRef.current?.abort();
    setLoading(false);
    setError(null);
    setResults(null);
    if (!queryError(cleanQuery({ ...next, semester }))) runSearch({ ...next, semester });
  }

  /** @param {string} value */
  function chooseSemester(value) {
    setSemester(value);
    save(SEMESTER_KEY, value);
  }

  /** Watch + a one-time nudge to turn on a channel if none is set up. */
  const handleWatch = useCallback(
    async (course) => {
      const ok = await watch(course);
      if (ok && !hasChannel && !firstWatchPrompted.current) {
        firstWatchPrompted.current = true;
        toast(t("toast.noChannel"), {
          action: emailAvailable
            ? { label: t("toast.useEmail"), onClick: enableEmail }
            : { label: t("toast.setup"), onClick: () => (window.location.hash = "/alerts") },
        });
      }
    },
    [watch, hasChannel, toast, t, enableEmail, emailAvailable],
  );

  const matching = useMemo(() => {
    const keyword = NEEDS_KEYWORD.has(form.category) ? "" : form.keyword;
    return results?.filter((c) => matchesSlots(c.Node, time.slots, time.within) && matchesKeyword(c, keyword)) ?? [];
  }, [results, time, form.category, form.keyword]);
  const visible = useMemo(() => {
    if (filter === "open") return matching.filter((c) => !isFull(c));
    if (filter === "full") return matching.filter(isFull);
    return matching;
  }, [matching, filter]);

  /** @param {import("../lib/search").Query} r */
  const recentLabel = (r) =>
    [r.category !== "all" && t(`search.category.${r.category}`), r.department, r.keyword].filter(Boolean).join(" · ");

  return (
    <div className="view">
      <header className="view-head view-head-row">
        <h1 className="view-title">{t("search.title")}</h1>
        <span className="select-wrap select-semester">
          <select aria-label={t("search.semester")} value={semester} onChange={(e) => onChange({ semester: e.target.value })}>
            {semesters.map((s) => (
              <option key={s.Semester} value={s.Semester}>
                {semesterLabel(s, t, lang)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={16} className="select-chevron" />
        </span>
      </header>

      <SearchForm
        query={{ ...form, semester }}
        loading={loading}
        errorId={error ? errorId : undefined}
        inputRef={inputRef}
        time={time}
        onTime={setTime}
        onChange={onChange}
        onCategory={onCategory}
        onSubmit={() => runSearch({ ...form, semester })}
        onClear={() => {
          const next = { ...EMPTY_FILTERS, category: form.category, department: form.department, dimension: form.dimension, keyword: form.keyword };
          setTime(ANY_TIME);
          onChange(next);
        }}
      />

      {error && (
        <div className="notice notice-error" role="alert" id={errorId}>
          <Icon name="alert" size={16} />
          <span>{error}</span>
          {canRetry && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => runSearch({ ...form, semester })}>
              {t("common.retry")}
            </button>
          )}
        </div>
      )}

      {loading && results === null && <ResultSkeleton />}

      {results === null && !loading && (
        <section className="idle">
          {recent.length > 0 && (
            <div className="recent">
              <div className="recent-head">
                <h2 className="label-sm">{t("search.recent")}</h2>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setRecent([]);
                    save(RECENT_KEY, null);
                  }}
                >
                  {t("search.clearRecent")}
                </button>
              </div>
              <div className="chips">
                {recent.map((r) => (
                  <button
                    key={queryKey(r)}
                    type="button"
                    className="chip"
                    onClick={() => {
                      const { semester: s, ...rest } = r;
                      setForm(rest);
                      chooseSemester(s);
                      runSearch(r);
                    }}
                  >
                    <Icon name="clock" size={14} />
                    {recentLabel(r)}
                    <span className="chip-meta">{r.semester}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <EmptyState icon="search" title={t(form.category === "department" ? "search.departmentPick" : "search.idleTitle")} body={t("search.idleBody")} compact />
        </section>
      )}

      {results !== null && (
        <section aria-labelledby="results-title" aria-busy={loading}>
          <div className="results-bar">
            <h2 id="results-title" className="results-count">
              {t("search.results", { count: visible.length })}
            </h2>
            {results.length > 0 && (
              <div className="results-tools">
                <div className="segmented segmented-sm" role="group" aria-label={t("search.filterLabel")}>
                  {["all", "open", "full"].map((key) => (
                    <button key={key} type="button" className="segmented-btn" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                      {t(`search.filter.${key}`)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={visible.length === 0}
                  onClick={() => downloadCsv(visible, `ntust-courses-${lastQuery?.semester ?? semester}.csv`, t)}
                >
                  {t("search.export")}
                </button>
              </div>
            )}
          </div>

          {results.length > 0 && resultLang !== lang && (
            <p className="results-lang">
              <Icon name="info" size={14} />
              {t("search.otherLang")}
            </p>
          )}

          {results.length === 0 ? (
            <EmptyState icon="search" title={t("search.noResultsTitle")} body={t("search.noResultsBody")} compact />
          ) : visible.length === 0 ? (
            <EmptyState icon="info" title={t(matching.length === 0 ? "search.filteredEmpty" : `search.filterEmpty.${filter}`)} compact />
          ) : (
            <ul className={`results ${loading ? "is-refreshing" : ""}`}>
              {visible.map((c) => (
                <CourseResult
                  key={`${c.Semester}-${c.CourseNo}`}
                  course={c}
                  watched={watchedSet.has(c.CourseNo)}
                  pending={pending.has(c.CourseNo)}
                  onWatch={handleWatch}
                  onUnwatch={unwatch}
                />
              ))}
            </ul>
          )}

          {fetchedAt && results.length > 0 && (
            <p className="results-foot">
              {t("search.updated", { time: new Date(fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
