/*! FullWidget lunar: the Chinese lunar calendar for widgets, with
    <script src="/__fw/lunar.js"></script>

    lunar.of(date)                       → { year, month (1–12), leap, day }
    lunar.toDate(year, month, day, leap) → the Date it falls on, or null when there's no such day
    lunar.leapMonth(year)                → the month repeated in that year (its 閏月), or 0
    lunar.monthDays(year, month, leap)   → 29 or 30; 0 when the year has no such month

    1901–2100 come from a table: the Hong Kong Observatory's, the same Windows and .NET use. The
    browser's own Chinese calendar (Intl, "-u-ca-chinese") works the months out by formula, and when
    a new moon falls a few minutes from midnight it can be a day off: all of the first month of 2027
    (new year on 6 Feb, not 7) and of 2030 (3 Feb, not 2). Outside the table, of() falls back to it;
    toDate() and the rest know nothing there. */
(function () {
  "use strict";

  const FIRST = 1901;
  // Per lunar year from 1901, five base-36 digits: (new year's day of the year, 0-based) << 17 |
  // (the month repeated, 0 = none) << 13 | a bit per month in order, the leap month in its place,
  // set when the month has 30 days. Made with .NET's ChineseLunisolarCalendar; checked day by day
  // against it from 1901-02-19 to 2101-01-28 (tests/e2e/lunar.mjs).
  const TABLE =
    "3tp3m2yu1x27nt63l9hn2nkpn1w8ra3ctwq2hyl51nh3m34evm2ao853qwpx2t6x71z82z3fmi52kqjv1q7vt3799l2ghaq3wjo2" +
    "2ytr924vgt3laae2qcae1tfp13cu6s2hz8p1qbo234gb62algm3o2ej2t6xj1z7p23fo7u2njys1t809378092dms33tpqr2ys6j" +
    "225i33ih7x2qctm1w9xx3cv502hykp1nhqr34fit2808d3o2eu2t6zx221ey3fn3m2ks6d1tave3a2bu2dqqd3qwlz2ys7q24yph" +
    "3ih912qd3m1w7fp3cvqd2hxl61ks5z31me32atei3o2ga2t755221qq3ihci2krol1qmob378ln2dsq33qv1p2vz3h24yuh3lay1" +
    "2qefm1waat3cvfp2jsr13wity31kty27qut3o2qd2t7s92236a3ihzm2nl7q1qdzq34fh32dsra3tobe2vzdh24urt3l9op2qd1v" +
    "1tfl73a0q32f5971ngpm31ld6281g53qwtg2w0951z98z3fo2d2kqi51qkdp34fjp2dz8q3tosy2ytut252dm3lave2qe8l1w8q6" +
    "3a0ra2f5bp1ngs234es227smd3o2sl2t64r1z6hj3cvcb2kqje1qe3a378tl2ec7m3tpw22ytd1251sb3ih572njjf1tisb3a0tp" +
    "2f5gq1nhw234g422auxx3o3z92t6xh1z8313fmwm2hxh11qene379hl2gnte3tqj62ytra24ymu3ih5j2njo61tcr93a15h2hxs9" +
    "1ksk331llf2808b3o2ej2qdsr1z87u3fn1m2krqd1qmve378sq2dtw53tpqt2vz1p225kd3ih852qcve1tdph3a2ed2hyyy1nogl" +
    "31ms62811q3o2fq2t7051z8aa3fnbm2ksdh1te8a34eq32axzr3qvfv2vz2z225li3ihd62qd761w9453a1xh2f5aj1knff31l7v";
  const LAST = FIRST + TABLE.length / 5 - 1;
  const DAY = 864e5;

  /** A Date's day number (days since 1970-01-01), by its local calendar date. */
  const dayNo = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
  /** The local Date at midnight of a day number. */
  const fromDayNo = (n) => { const u = new Date(n * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()); };

  const years = new Map();
  /** A lunar year from the table: { start (day number of its new year), leap, lengths[] }, or null. */
  function year(y) {
    if (!(y >= FIRST && y <= LAST)) return null;
    let Y = years.get(y);
    if (!Y) {
      const v = parseInt(TABLE.substr((y - FIRST) * 5, 5), 36);
      const leap = (v >> 13) & 15;
      const lengths = [];
      for (let k = 0; k < (leap ? 13 : 12); k++) lengths.push((v >> k) & 1 ? 30 : 29);
      Y = { start: Math.round(Date.UTC(y, 0, 1) / DAY) + (v >> 17), leap, lengths };
      years.set(y, Y);
    }
    return Y;
  }

  /** Where a month is in its year's list of months: after the leap month, one further on. */
  function slot(Y, month, leap) {
    if (!(month >= 1 && month <= 12)) return -1;
    if (leap) return Y.leap === month ? month : -1;
    return Y.leap && month > Y.leap ? month : month - 1;
  }

  const intl = (() => { try { return new Intl.DateTimeFormat("en-u-ca-chinese", { year: "numeric", month: "numeric", day: "numeric" }); } catch { return null; } })();
  function ofIntl(d) {
    if (!intl) return null;
    const p = Object.fromEntries(intl.formatToParts(d).map((x) => [x.type, x.value]));
    return { year: +p.relatedYear, month: parseInt(p.month, 10), leap: /bis/.test(p.month), day: +p.day };
  }

  function of(date) {
    const n = dayNo(date);
    let y = date.getFullYear();
    let Y = year(y);
    if (!Y || n < Y.start) { Y = year(y - 1); y--; } // January, before the new year: last year's
    if (!Y) return ofIntl(date);
    let off = n - Y.start;
    for (let k = 0; k < Y.lengths.length; k++) {
      if (off < Y.lengths[k]) {
        const leap = Y.leap > 0 && k === Y.leap;
        const month = Y.leap && k >= Y.leap ? k : k + 1;
        return { year: y, month, leap, day: off + 1 };
      }
      off -= Y.lengths[k];
    }
    return ofIntl(date); // can't happen: the next year starts where this one ends
  }

  function monthDays(y, month, leap = false) {
    const Y = year(y);
    const k = Y ? slot(Y, month, leap) : -1;
    return k < 0 ? 0 : Y.lengths[k];
  }

  function toDate(y, month, day, leap = false) {
    const Y = year(y);
    const k = Y ? slot(Y, month, leap) : -1;
    if (k < 0 || !(day >= 1 && day <= Y.lengths[k])) return null;
    let n = Y.start + day - 1;
    for (let i = 0; i < k; i++) n += Y.lengths[i];
    return fromDayNo(n);
  }

  const leapMonth = (y) => year(y)?.leap || 0;

  window.lunar = Object.freeze({ of, toDate, leapMonth, monthDays, FIRST, LAST });
})();
