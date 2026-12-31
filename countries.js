/* Swell country profiles: each one knows its tax year, how a salary is taxed, how side
   profit stacks on top, its sales-tax line, its prepayment rhythm and its retirement rules.
   Pure maths, no DOM, so every profile can be unit-tested in Node. All amounts are annual. */
var SwellCountries = (function () {
  'use strict';

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function pos(v) { return Math.max(0, num(v)); }
  function band(x, lo, hi) { return Math.max(0, Math.min(x, hi) - lo); }
  function bracketTax(x, brackets) { // brackets: [[from, rate], ...] ascending
    var t = 0;
    for (var i = 0; i < brackets.length; i++) {
      var lo = brackets[i][0], hi = i + 1 < brackets.length ? brackets[i + 1][0] : Infinity;
      t += band(x, lo, hi) * brackets[i][1];
    }
    return t;
  }

  // Figures that change every January, by calendar year. use(date) picks the year in force, or the latest one known.
  var T = {
    DE: { // 2027: no new tariff was enacted by 31 Dec 2026, so the 2026 §32a formula stays in force; ceilings and care rates changed
      2026: { rv: 101400, kv: 69750, care: 0.024, basis: 30826 },
      2027: { rv: 106200, kv: 76500, care: 0.027, basis: 32308 }
    },
    AT: {
      2026: { br: [[0, 0], [13539, 0.20], [21992, 0.30], [36458, 0.40], [70365, 0.48], [104859, 0.50], [1000000, 0.55]], vab: 496, hbg: 6930, svsMax: 97020, uv: 155.40, free: 2615, capFrom: null, prem: 3817.04,
        cut: function (m) { return m <= 2225 ? 0.0295 : m <= 2427 ? 0.0195 : m <= 2630 ? 0.0095 : 0; } },
      2027: { br: [[0, 0], [13846, 0.20], [22491, 0.30], [37285, 0.40], [71960, 0.48], [107236, 0.50], [1000000, 0.55]], vab: 508, hbg: 7410, svsMax: 103740, uv: 162.60, free: 2675, capFrom: 2547, prem: 4081.43,
        cut: function (m) { return m <= 2327 ? 0.0245 : m <= 2539 ? 0.0145 : m <= 2751 ? 0.0045 : 0; } } // for a job already running before 2027
    }
  };
  var FIRST = 2026, LAST = 2027, Y = FIRST; // the calendar-year tables now in use

  // ---------------------------------------------------------------- Australia, FY2026-27
  var AU_BR = [[0, 0], [18200, 0.15], [45000, 0.30], [135000, 0.37], [190000, 0.45]];
  function auLito(x) {
    if (x <= 37500) return 700;
    if (x <= 45000) return 700 - (x - 37500) * 0.05;
    if (x <= 66667) return Math.max(0, 325 - (x - 45000) * 0.015);
    return 0;
  }
  function auMedicare(x) {
    var lo = 28011, hi = lo * 1.25;
    if (x <= lo) return 0;
    if (x < hi) return Math.min((x - lo) * 0.10, x * 0.02);
    return x * 0.02;
  }
  function auMls(x, s) {
    if (s.privateHospital !== false) return 0;
    var rate = x > 164000 ? 0.015 : x > 123000 ? 0.0125 : x > 105000 ? 0.01 : 0;
    return x * rate;
  }
  function auTotal(x, s) { x = pos(x); return Math.max(0, bracketTax(x, AU_BR) - auLito(x)) + auMedicare(x) + auMls(x, s || {}); }

  var AU = {
    code: 'AU', currency: 'AUD', locale: { en: 'en-AU', de: 'de-DE' },
    year: { start: '2026-07-01', end: '2027-06-30', label: '2026-27' },
    bands: [[0, 0, '0%'], [18200, 0.15, '15%'], [45000, 0.30, '30%'], [135000, 0.37, '37%'], [190000, 0.45, '45%']],
    bandsMax: 200000,
    salary: function (g, s) { var t = auTotal(pos(g) - Math.min(1000, pos(g)), s); return { tax: t, social: 0, total: t }; }, // $1,000 standard deduction on wages from 2026-27
    combined: function (g, side, s) { return auTotal(pos(g) - Math.min(1000, pos(g)) + pos(side), s); },
    salesTax: { rate: 0.10, threshold: 75000 },
    instalments: { perYear: 4, likely: function (tax, net) { return net >= 4000 && tax >= 1000; } },
    retirement: { employerRate: 0.12, cap: 32500, deductible: true,
      used: function (g) { return Math.min(pos(g), 270830) * 0.12; }, // SG stops at the maximum contribution base
      saving: function (personal, marginal) { return personal * Math.max(0, marginal - 0.15); } },
    settings: ['privateHospital'],
    keyDates: [
      { date: '2026-10-28', key: 'au_q1', kind: 'tax', instalment: true },
      { nominal: '2026-10-31', date: '2026-11-02', key: 'au_return', kind: 'tax' },
      { nominal: '2027-02-28', date: '2027-03-01', key: 'au_q2', kind: 'tax', instalment: true },
      { date: '2027-04-28', key: 'au_q3', kind: 'tax', instalment: true },
      { date: '2027-06-15', key: 'au_super', kind: 'super' },
      { date: '2027-06-30', key: 'au_eofy', kind: 'tax' },
      { date: '2027-07-28', key: 'au_q4', kind: 'tax', instalment: true }
    ]
  };

  // ---------------------------------------------------------------- Germany, 2026 (Steuerklasse I)
  // §32a EStG 2026: zvE and tax both rounded down to whole euros.
  function deEst(x) {
    x = Math.floor(pos(x));
    var t;
    if (x <= 12348) t = 0;
    else if (x <= 17799) { var y = (x - 12348) / 10000; t = (914.51 * y + 1400) * y; }
    else if (x <= 69878) { var z = (x - 17799) / 10000; t = (173.10 * z + 2397) * z + 1034.87; }
    else if (x <= 277825) t = 0.42 * x - 11135.63;
    else t = 0.45 * x - 19470.38;
    return Math.floor(t);
  }
  function deSoli(est) { return est <= 20350 ? 0 : Math.min(est * 0.055, (est - 20350) * 0.119); }
  // Employee social insurance; freelance side profit stays outside it while the job is the main one.
  function deSocial(g, s) {
    g = pos(g);
    var d = T.DE[Y], rv = Math.min(g, d.rv), kv = Math.min(g, d.kv);
    var pension = rv * 0.093, unemp = rv * 0.013, health = kv * (0.073 + 0.0145);
    var care = kv * (s.hasChildren ? 0.018 : d.care);
    return { total: pension + unemp + health + care, deductible: pension + health * 0.96 + care };
  }
  // §46 EStG / §70 EStDV: side profit up to €410 is tax-free, then phased in up to €820.
  function deSideTaxable(p) { p = pos(p); return p <= 410 ? 0 : p < 820 ? 2 * p - 820 : p; }
  function deTax(g, side, s) {
    var soc = deSocial(g, s);
    var zve = Math.max(0, pos(g) - (g > 0 ? 1230 : 0) - 36 - soc.deductible + deSideTaxable(side));
    var church = s.churchTax === '8' ? 0.08 : s.churchTax === '9' ? 0.09 : 0;
    var est = deEst(zve);
    if (church) est = deEst(zve - est * church); // church tax paid is itself deductible (§10 EStG)
    return { tax: est + deSoli(est) + est * church, social: soc.total };
  }
  var DE = {
    figures: function () { return {}; },
    code: 'DE', currency: 'EUR', locale: { en: 'en-IE', de: 'de-DE' },
    year: { start: '2026-01-01', end: '2026-12-31', label: '2026' },
    bands: [[0, 0, '0%'], [12348, 0.20, '14–42%'], [69878, 0.42, '42%'], [277825, 0.45, '45%']], // the 14–42% zone rises smoothly
    bandsMax: 160000,
    salary: function (g, s) { var r = deTax(g, 0, s || {}); return { tax: r.tax, social: r.social, total: r.tax + r.social }; },
    combined: function (g, side, s) { var r = deTax(g, side, s || {}); return r.tax + r.social; },
    // Kleinunternehmer (§19 UStG): over €25,000 net last year means 19% from this year; over €100,000 this year means at once.
    salesTax: { rate: 0.19, threshold: 25000, hardCap: 100000 },
    instalments: { perYear: 4, likely: function (tax) { return tax >= 400; } },
    retirement: { employerRate: 0, get cap() { return T.DE[Y].basis; }, deductible: true,
      // Statutory pension contributions (employee and employer) already count towards the Basisrente cap.
      used: function (g) { return Math.min(pos(g), T.DE[Y].rv) * 0.186; },
      saving: function (personal, marginal) { return personal * marginal; } },
    settings: ['churchTax', 'hasChildren'],
    keyDates: [
      { date: '2026-03-10', key: 'de_vz', kind: 'tax', instalment: true },
      { date: '2026-06-10', key: 'de_vz', kind: 'tax', instalment: true },
      { date: '2026-07-31', key: 'de_return25', kind: 'tax' },
      { date: '2026-09-10', key: 'de_vz', kind: 'tax', instalment: true },
      { date: '2026-12-10', key: 'de_vz', kind: 'tax', instalment: true },
      { date: '2026-12-15', key: 'de_ruerup', kind: 'super' },
      { date: '2026-12-31', key: 'de_yearend', kind: 'tax' },
      { date: '2027-03-10', key: 'de_vz', kind: 'tax', instalment: true },
      { nominal: '2027-07-31', date: '2027-08-02', key: 'de_return26', kind: 'tax' }
    ]
  };

  // ---------------------------------------------------------------- United Kingdom, 2026/27
  // Bands apply to taxable income (after the personal allowance, which tapers away from £100,000).
  var GB_RUK = [[0, 0.20], [37700, 0.40], [125140, 0.45]];
  var GB_SCO = [[0, 0.19], [3967, 0.20], [16956, 0.21], [31092, 0.42], [62430, 0.45], [125140, 0.48]];
  function gbIncomeTax(income, s) {
    income = pos(income);
    var pa = Math.max(0, 12570 - Math.max(0, (income - 100000) / 2));
    return bracketTax(Math.max(0, income - pa), s.scotland ? GB_SCO : GB_RUK);
  }
  function gbClass1(g) { g = pos(g); return band(g, 12570, 50270) * 0.08 + Math.max(0, g - 50270) * 0.02; }
  function gbClass4(p) { p = pos(p); return band(p, 12570, 50270) * 0.06 + Math.max(0, p - 50270) * 0.02; }
  // Trading allowance: receipts up to £1,000 are tax-free; above that, deduct £1,000 or real expenses, whichever is more.
  function gbSide(p, s) { p = pos(p); var exp = pos(s && s.businessExpenses), receipts = p + exp; return receipts <= 1000 ? 0 : Math.max(0, receipts - Math.max(1000, exp)); }
  var GB = {
    code: 'GB', currency: 'GBP', locale: { en: 'en-GB', de: 'de-DE' },
    year: { start: '2026-04-06', end: '2027-04-05', label: '2026/27' },
    bands: [[0, 0, '0%'], [12570, 0.20, '20%'], [50270, 0.40, '40%'], [100000, 0.60, '60%'], [125140, 0.45, '45%']],
    bandsMax: 160000,
    salary: function (g, s) { s = s || {}; var t = gbIncomeTax(g, s), ni = gbClass1(g); return { tax: t, social: ni, total: t + ni }; },
    combined: function (g, side, s) { s = s || {}; var p = gbSide(side, s); return gbIncomeTax(pos(g) + p, s) + gbClass1(g) + gbClass4(p); },
    salesTax: { rate: 0.20, threshold: 90000 },
    // Payments on account: bill over £1,000 and under 80% of it collected at source.
    instalments: { perYear: 2, likely: function (tax, net, ctx) { var paye = ctx && ctx.salaryTax || 0; return tax > 1000 && paye / (paye + tax) < 0.8; } },
    retirement: { employerRate: 0, cap: 60000, deductible: true,
      used: function () { return 0; },
      // Relief at source gives back income tax (not NI) at your top rates.
      saving: function (personal, marginal, g, side, s) {
        var inc = pos(g) + gbSide(side, s);
        return Math.max(0, gbIncomeTax(inc, s || {}) - gbIncomeTax(inc - pos(personal), s || {}));
      } },
    settings: ['scotland'],
    keyDates: [
      { date: '2026-07-31', key: 'gb_poa2_prev', kind: 'tax', instalment: true },
      { date: '2026-10-05', key: 'gb_register', kind: 'tax' },
      { date: '2027-01-31', key: 'gb_jan', kind: 'tax', instalment: true },
      { date: '2027-04-05', key: 'gb_yearend', kind: 'tax' },
      { date: '2027-04-05', key: 'gb_pension', kind: 'super' },
      { date: '2027-07-31', key: 'gb_poa2', kind: 'tax', instalment: true }
    ]
  };

  // ---------------------------------------------------------------- Austria, 2026
  // Salary is the annual gross across 14 payments; the 13th and 14th are taxed apart at 6%.
  function atTariff(x) { return bracketTax(pos(x), T.AT[Y].br); }
  // 13th and 14th: tax-free up to the Freigrenze, then €620 free, 6%, and higher steps for very high pay.
  function atSpecial(special, sv) {
    var d = T.AT[Y], base = special - sv; if (special <= d.free) return 0;
    var tax = band(base, 620, 25000) * 0.06 + band(base, 25000, 50000) * 0.27 + band(base, 50000, 83333) * 0.3575 + Math.max(0, base - 83333) * 0.5;
    return d.capFrom ? Math.min(tax, Math.max(0, base - d.capFrom) * 0.30) : tax;
  }
  function atSalaryParts(g) {
    g = pos(g);
    var d = T.AT[Y], month = g / 14, regular = month * 12, special = month * 2, cut = d.cut(month); // lower unemployment share on low pay
    var svReg = Math.min(month, d.hbg) * 12 * (0.1807 - cut), svSpec = Math.min(special, d.hbg * 2) * (0.1707 - cut);
    return { regularTaxable: Math.max(0, regular - svReg - (g > 0 ? 132 : 0)), sv: svReg + svSpec, specTax: atSpecial(special, svSpec), vab: g > 0 ? d.vab : 0 };
  }
  // Neue Selbständige: SVS once profit passes €6,613.20; contributions are business costs,
  // then the 15% Grundfreibetrag (on up to €33,000) and the €730 Veranlagungsfreibetrag apply.
  function atSide(g, p) {
    p = pos(p);
    var svs = 0;
    if (p > 6613.20) {
      var d = T.AT[Y], base = Math.min(p, Math.max(0, d.svsMax - Math.min(pos(g), d.svsMax)));
      svs = base * (0.185 + 0.068 + 0.0153) + d.uv;
    }
    var profit = Math.max(0, p - svs);
    var taxable = profit - Math.min(profit, 33000) * 0.15;
    if (g > 0) taxable = taxable <= 730 ? 0 : taxable < 1460 ? 2 * taxable - 1460 : taxable;
    return { svs: svs, taxable: taxable };
  }
  function atTotal(g, side) {
    var sp = atSalaryParts(g), sd = atSide(g, side);
    var tax = Math.max(0, atTariff(sp.regularTaxable + sd.taxable) - sp.vab) + sp.specTax;
    return { tax: tax, social: sp.sv + sd.svs };
  }
  var AT = {
    figures: function () { return { free: T.AT[Y].br[1][0] }; },
    code: 'AT', currency: 'EUR', locale: { en: 'en-IE', de: 'de-AT' },
    year: { start: '2026-01-01', end: '2026-12-31', label: '2026' },
    get bands() { return T.AT[Y].br.slice(0, 6).map(function (b) { return [b[0], b[1], Math.round(b[1] * 100) + '%']; }); },
    bandsMax: 130000,
    salary: function (g) { var r = atTotal(g, 0); return { tax: r.tax, social: r.social, total: r.tax + r.social }; },
    combined: function (g, side) { var r = atTotal(g, side); return r.tax + r.social; },
    salesTax: { rate: 0.20, threshold: 55000 },
    instalments: { perYear: 4, likely: function (tax) { return tax >= 300; } },
    // Prämienbegünstigte Zukunftsvorsorge: no deduction, but a 4.25% state premium on up to €3,817.04.
    retirement: { employerRate: 0, get cap() { return T.AT[Y].prem; }, deductible: false,
      used: function () { return 0; },
      saving: function (personal) { return Math.min(pos(personal), T.AT[Y].prem) * 0.0425; } },
    settings: [],
    keyDates: [
      { nominal: '2026-02-15', date: '2026-02-16', key: 'at_vz', kind: 'tax', instalment: true },
      { date: '2026-05-15', next: '2027-05-18', key: 'at_vz', kind: 'tax', instalment: true },
      { date: '2026-06-30', key: 'at_return25', kind: 'tax' },
      { nominal: '2026-08-15', date: '2026-08-17', key: 'at_vz', kind: 'tax', instalment: true },
      { nominal: '2026-11-15', date: '2026-11-16', key: 'at_vz', kind: 'tax', instalment: true },
      { date: '2026-12-31', key: 'at_yearend', kind: 'tax' },
      { date: '2027-02-15', key: 'at_vz', kind: 'tax', instalment: true },
      { date: '2027-06-30', key: 'at_return26', kind: 'tax' }
    ]
  };

  // ---------------------------------------------------------------- United States, 2026 and 2027
  // Federal: Rev. Proc. 2025-32 and 2026-35, by filing status. Side profit adds self-employment tax, half of which is
  // deductible, and earns the 20% QBI deduction. States use the latest table each has published.
  T.US = {
    2026: { ss: 184500, sep: 72000, minQbi: 400, activeQbi: 1000, fed: {
      single: { std: 16100, qbi: 201750, br: [[0, 0.10], [12400, 0.12], [50400, 0.22], [105700, 0.24], [201775, 0.32], [256225, 0.35], [640600, 0.37]] },
      mfj: { std: 32200, qbi: 403500, br: [[0, 0.10], [24800, 0.12], [100800, 0.22], [211400, 0.24], [403550, 0.32], [512450, 0.35], [768700, 0.37]] },
      hoh: { std: 24150, qbi: 201750, br: [[0, 0.10], [17700, 0.12], [67450, 0.22], [105700, 0.24], [201750, 0.32], [256200, 0.35], [640600, 0.37]] } },
      caSdi: 0.013, nyPfl: [0.00432, 411.91], nyRates: [0.039, 0.044, 0.0515, 0.054, 0.059, 0.0685, 0.0965, 0.103, 0.109], il: [2925, 5850, 2925], maSurtax: 1107750, waPfml: 0.00807 },
    2027: { ss: 192300, sep: 75000, minQbi: 415, activeQbi: 1030, fed: {
      single: { std: 16600, qbi: 208300, br: [[0, 0.10], [12800, 0.12], [52025, 0.22], [109125, 0.24], [208325, 0.32], [264550, 0.35], [661375, 0.37]] },
      mfj: { std: 33200, qbi: 416600, br: [[0, 0.10], [25600, 0.12], [104050, 0.22], [218250, 0.24], [416650, 0.32], [529100, 0.35], [793650, 0.37]] },
      hoh: { std: 24925, qbi: 208300, br: [[0, 0.10], [18250, 0.12], [69650, 0.22], [109100, 0.24], [208300, 0.32], [264550, 0.35], [661350, 0.37]] } },
      caSdi: 0.014, nyPfl: [0.00452, 451.81], nyRates: [0.038, 0.043, 0.0505, 0.053, 0.058, 0.0685, 0.0965, 0.103, 0.109], il: [3025, 6050, 3025], maSurtax: 1143700, waPfml: 0.008484 }
  };
  var ST = ['single', 'mfj', 'hoh'];
  function usStatus(s) { return ST.indexOf(s && s.filing) >= 0 ? s.filing : 'single'; }
  function usSpouse(s) { return usStatus(s) === 'mfj' ? pos(s.spouseIncome) : 0; }
  var CA26 = { // California's 2026 schedules, the latest published, with the 1% over $1 million merged in
    single: { std: 5900, credit: 158, br: [[0, 0.01], [11456, 0.02], [27157, 0.04], [42861, 0.06], [59498, 0.08], [75197, 0.093], [384109, 0.103], [460927, 0.113], [768213, 0.123], [1000000, 0.133]] },
    mfj: { std: 11800, credit: 316, br: [[0, 0.01], [22912, 0.02], [54314, 0.04], [85722, 0.06], [118996, 0.08], [150394, 0.093], [768218, 0.103], [921854, 0.113], [1000000, 0.123], [1536426, 0.133]] },
    hoh: { std: 11800, credit: 158, br: [[0, 0.01], [22927, 0.02], [54316, 0.04], [70018, 0.06], [86654, 0.08], [102356, 0.093], [522385, 0.103], [626864, 0.113], [1000000, 0.123], [1044771, 0.133]] }
  };
  var NY_FROM = { single: [0, 8500, 11700, 13900, 80650, 215400, 1077550, 5000000, 25000000], mfj: [0, 17150, 23600, 27900, 161550, 323200, 2155350, 5000000, 25000000], hoh: [0, 12800, 17650, 20900, 107650, 269300, 1616450, 5000000, 25000000] };
  // Single-rate states: r = rate by year; d = deduction plus exemption for single / joint / head of household; from = tax-free slice above it.
  var US_FLAT = {
    AZ: { r: [0.025, 0.025], d: [16100, 32200, 24150] }, GA: { r: [0.0499, 0.0499], d: [15000, 30000, 15000] }, IA: { r: [0.038, 0.038], d: 'fed', credit: [40, 80, 80] },
    ID: { r: [0.053, 0.053], d: [16100, 32200, 24150], from: [4811, 9622, 9622] }, IN: { r: [0.0295, 0.029], d: [1000, 2000, 1000] }, KY: { r: [0.035, 0.035], d: [3360, 3360, 3360], d27: [3470, 3470, 3470] },
    LA: { r: [0.03, 0.03], d: [12838, 25676, 25676] }, MI: { r: [0.0425, 0.0425], d: [5900, 11800, 5900], d27: [6100, 12200, 6100] }, MS: { r: [0.04, 0.0375], d: [8300, 16600, 11400], from: [10000, 10000, 10000] },
    NC: { r: [0.0399, 0.0349], d: [12750, 25500, 19125] }, PA: { r: [0.0307, 0.0307], d: [0, 0, 0] }
  };
  var US_NONE = ['AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WA', 'WY'];
  function usFica(g, s) { var d = T.US[Y], sp = usSpouse(s), thr = usStatus(s) === 'mfj' ? 250000 : 200000; g = pos(g); return Math.min(g, d.ss) * 0.062 + g * 0.0145 + (Math.max(0, g + sp - thr) - Math.max(0, sp - thr)) * 0.009; }
  function usSe(g, p, s) {
    var base = pos(p) * 0.9235, d = T.US[Y], thr = usStatus(s) === 'mfj' ? 250000 : 200000;
    if (base < 400) return { tax: 0, half: 0 };
    var ss = Math.min(base, Math.max(0, d.ss - pos(g))) * 0.124, med = base * 0.029;
    var addl = Math.max(0, base - Math.max(0, thr - pos(g) - usSpouse(s))) * 0.009;
    return { tax: ss + med + addl, half: (ss + med) / 2 };
  }
  function usState(agi, g, s) {
    var code = s.region || 'CA', d = T.US[Y], f = usStatus(s), i = ST.indexOf(f), y = Y - FIRST, tax = 0, br, ti;
    if (US_NONE.indexOf(code) >= 0) return code === 'WA' ? Math.min(pos(g), d.ss) * d.waPfml + pos(g) * 0.0058 : 0; // paid leave and WA Cares
    if (code === 'OTHER') return Math.max(0, agi - d.fed[f].std) * pos(s.regionRate) / 100;
    if (code === 'NY') {
      br = NY_FROM[f].map(function (from, k) { return [from, d.nyRates[k]]; }); ti = Math.max(0, agi - [8000, 16050, 11200][i]); tax = bracketTax(ti, br);
      if (agi > 107650) { // benefit recapture: lower brackets phase out at high incomes
        var lim = NY_FROM[f][5], r4 = d.nyRates[4], step = r4 * lim - bracketTax(lim, br);
        tax += ti <= lim ? Math.min(1, (agi - 107650) / 50000) * Math.max(0, r4 * ti - tax) : step + Math.min(1, Math.max(0, agi - lim) / 50000) * Math.max(0, d.nyRates[5] * ti - tax - step);
      }
      return tax + Math.min(pos(g) * d.nyPfl[0], d.nyPfl[1]);
    }
    if (code === 'IL') return Math.max(0, agi - (agi > (f === 'mfj' ? 500000 : 250000) ? 0 : d.il[i])) * 0.0495;
    if (code === 'MA') return bracketTax(Math.max(0, agi - [4400, 8800, 6800][i]), [[0, 0.05], [d.maSurtax, 0.09]]) + Math.min(pos(g), d.ss) * 0.0046;
    if (code === 'CO') { ti = Math.max(0, agi - d.fed[f].std); return y ? bracketTax(ti, [[0, 0.037], [25000, 0.042], [100000, 0.044], [500000, 0.074], [750000, 0.079], [1000000, 0.084]]) : ti * 0.044; }
    if (code === 'UT') return Math.max(0, agi * 0.0445 - Math.max(0, d.fed[f].std * 0.06 - Math.max(0, agi - [18213, 36426, 27320][i]) * 0.013));
    if (code === 'OH') { ti = Math.max(0, agi - (f === 'mfj' ? 2 : 1) * (agi <= 40000 ? 2400 : agi <= 80000 ? 2150 : agi < 500000 ? 1900 : 0)); return ti <= 26050 ? 0 : 332 + (ti - 26050) * 0.0275; }
    var flat = US_FLAT[code];
    if (flat) return Math.max(0, Math.max(0, agi - (flat.d === 'fed' ? d.fed[f].std : (y && flat.d27 || flat.d)[i]) - (flat.from ? flat.from[i] : 0)) * flat.r[y] - (flat.credit ? flat.credit[i] : 0));
    var c = CA26[f]; return Math.max(0, bracketTax(Math.max(0, agi - c.std), c.br) - c.credit) + pos(g) * d.caSdi;
  }
  // extraDeduction: a deductible retirement contribution (lowers income tax, not SE tax).
  function usParts(g, p, s, extraDeduction) {
    g = pos(g); p = pos(p); s = s || {};
    var d = T.US[Y], F = d.fed[usStatus(s)], sp = usSpouse(s), wide = usStatus(s) === 'mfj' ? 150000 : 75000;
    var se = usSe(g, p, s);
    var agi = g + sp + p - se.half - pos(extraDeduction);
    var pre = Math.max(0, agi - F.std);
    var qbi = Math.max(0, p - se.half - pos(extraDeduction));
    var qbiDed = 0.2 * Math.min(qbi, pre) * (1 - Math.min(1, Math.max(0, pre - F.qbi) / wide)); // treated as a service business above the threshold
    if (qbi >= d.activeQbi) qbiDed = Math.max(qbiDed, Math.min(d.minQbi, pre));
    var income = bracketTax(Math.max(0, pre - qbiDed), F.br) + usState(agi, g, s);
    if (sp) { // on a joint return, the part of the wage tax that belongs to the spouse's pay isn't yours to carry
      var j = Math.max(0, g + sp - F.std), both = bracketTax(j, F.br) + usState(g + sp, g, s);
      income -= both * sp / (g + sp);
    }
    return { income: Math.max(0, income), payroll: usFica(g, s) + se.tax };
  }
  var US = {
    code: 'US', currency: 'USD', locale: { en: 'en-US', de: 'de-DE' },
    year: { start: '2026-01-01', end: '2026-12-31', label: '2026' },
    bandsMax: 200000,
    get bands() { return this.bandsFor({}); },
    bandsFor: function (s) { // the slices your own pay moves through, after the standard deduction and any spouse's income
      var F = T.US[Y].fed[usStatus(s)], sp = usSpouse(s), out = [[0, 0, '0%']];
      F.br.slice(0, 6).forEach(function (b) { var at = Math.max(0, b[0] + F.std - sp); if (at > 0) out.push([at, b[1], Math.round(b[1] * 100) + '%']); else out = [[0, b[1], Math.round(b[1] * 100) + '%']]; });
      return out;
    },
    figures: function (s) { var d = T.US[Y]; return { std: d.fed[usStatus(s)].std, wages: d.ss }; },
    regions: ['AK', 'AZ', 'CA', 'CO', 'FL', 'GA', 'ID', 'IL', 'IN', 'IA', 'KY', 'LA', 'MA', 'MI', 'MS', 'NV', 'NH', 'NY', 'NC', 'OH', 'PA', 'SD', 'TN', 'TX', 'UT', 'WA', 'WY', 'OTHER'], defaultRegion: 'CA',
    salary: function (g, s) { var r = usParts(g, 0, s, 0); return { tax: r.income, social: r.payroll, total: r.income + r.payroll }; },
    combined: function (g, side, s) { var r = usParts(g, side, s, 0); return r.income + r.payroll; },
    salesTax: { rate: 0, threshold: 0 }, // no VAT; design services are generally outside state sales tax
    instalments: { perYear: 4, likely: function (tax) { return tax >= 1000; } },
    // SEP-IRA: up to 20% of net self-employment earnings within the yearly cap; it lowers income tax, not SE tax.
    retirement: { employerRate: 0, get cap() { return T.US[Y].sep; }, deductible: true,
      used: function () { return 0; },
      capFor: function (g, side, s) { return Math.min(T.US[Y].sep, 0.2 * Math.max(0, pos(side) - usSe(g, side, s).half)); },
      saving: function (personal, marginal, g, side, s) {
        return Math.max(0, usParts(g, side, s, 0).income - usParts(g, side, s, personal).income);
      } },
    settings: ['filing'],
    keyDates: [
      { date: '2026-04-15', key: 'us_apr', kind: 'tax', instalment: true },
      { date: '2026-06-15', key: 'us_q2', kind: 'tax', instalment: true },
      { date: '2026-09-15', key: 'us_q3', kind: 'tax', instalment: true },
      { date: '2026-12-31', key: 'us_solo', kind: 'super' },
      { date: '2027-01-15', next: '2028-01-18', key: 'us_q4', kind: 'tax', instalment: true }, // 2028: weekend, then Martin Luther King Jr. Day
      { date: '2027-04-15', next: '2028-04-18', key: 'us_return', kind: 'tax' } // 2028: weekend, then Emancipation Day in Washington DC
    ]
  };

  // ---------------------------------------------------------------- Canada, 2026 and 2027 (single)
  // Federal 14% bottom rate; CPP/QPP and EI on salary; side profit pays both CPP halves only on
  // whatever room the salary leaves below the YMPE/YAMPE. Figures from CRA T4127 and Revenu Québec.
  T.CA = {
    2026: { fed: [[0, 0.14], [58523, 0.205], [117045, 0.26], [181440, 0.29], [258482, 0.33]], bpa: 16452, drop: 1623, from: 181440, span: 77042, job: 1501,
      ympe: 74600, yampe: 85000, cpp: 0.0595, qpp: 0.063, ei: 68900, eiR: 0.0163, eiQ: 0.013, qpip: 103000, sur: [5818, 7446], hsf: [18500, 64355], rrsp: 33810,
      ON: { br: [[0, 0.0505], [53891, 0.0915], [107785, 0.1116], [150000, 0.1216], [220000, 0.1316]], bpa: 12989, credit: 0.0505, vat: 0.13 },
      BC: { br: [[0, 0.056], [50363, 0.077], [100728, 0.105], [115648, 0.1229], [140430, 0.147], [190405, 0.168], [265545, 0.205]], bpa: 13216, credit: 0.056, vat: 0.05 },
      AB: { br: [[0, 0.08], [61200, 0.10], [154259, 0.12], [185111, 0.13], [246813, 0.14], [370220, 0.15]], bpa: 22769, credit: 0.08, vat: 0.05 },
      QC: { br: [[0, 0.14], [54345, 0.19], [108680, 0.24], [132245, 0.2575]], bpa: 18952, credit: 0.14, vat: 0.14975 } },
    2027: { fed: [[0, 0.14], [60044, 0.205], [120088, 0.26], [186157, 0.29], [265203, 0.33]], bpa: 16879, drop: 1665, from: 186157, span: 79046, job: 1540,
      ympe: 76700, yampe: 87400, cpp: 0.0575, qpp: 0.063, ei: 70800, eiR: 0.0164, eiQ: 0.0129, qpip: 106000, sur: [5940, 7603], hsf: [19085, 66380], rrsp: 35390,
      ON: { br: [[0, 0.0505], [55023, 0.0915], [110049, 0.1116], [150000, 0.1216], [220000, 0.1316]], bpa: 13261, credit: 0.0505, vat: 0.13 },
      BC: { br: [[0, 0.056], [50363, 0.077], [100728, 0.105], [115648, 0.1229], [140430, 0.147], [190405, 0.168], [265545, 0.205]], bpa: 13216, credit: 0.056, vat: 0.05 },
      AB: { br: [[0, 0.08], [62424, 0.10], [157344, 0.12], [188813, 0.13], [251750, 0.14], [377625, 0.15]], bpa: 23225, credit: 0.08, vat: 0.05 },
      QC: { br: [[0, 0.14], [56055, 0.19], [112105, 0.24], [136410, 0.2575]], bpa: 19549, credit: 0.14, vat: 0.14975 } }
  };
  var CA_PROV = T.CA[2026]; // sales tax rates are the same in both years
  function caOhp(x) { // Ontario Health Premium on taxable income
    if (x <= 20000) return 0;
    if (x <= 36000) return Math.min(300, (x - 20000) * 0.06);
    if (x <= 48000) return Math.min(450, 300 + (x - 36000) * 0.06);
    if (x <= 72000) return Math.min(600, 450 + (x - 48000) * 0.25);
    if (x <= 200000) return Math.min(750, 600 + (x - 72000) * 0.25);
    return Math.min(900, 750 + (x - 200000) * 0.25);
  }
  function caParts(g, p, s, extraDeduction) {
    g = pos(g); p = pos(p); s = s || {};
    var qc = s.region === 'QC', d = T.CA[Y];
    var rate = qc ? d.qpp : d.cpp, baseRate = rate - 0.01;
    // Salary: pension plan, second tier, EI (and QPIP in Québec).
    var contrib = band(g, 3500, d.ympe), cpp2 = band(g, d.ympe, d.yampe) * 0.04;
    var cpp = contrib * rate, cppBase = contrib * baseRate, cppAdd = contrib * 0.01;
    var ei = Math.min(g, d.ei) * (qc ? d.eiQ : d.eiR), qpip = qc ? Math.min(g, d.qpip) * 0.0043 : 0;
    // Side profit: both halves, only on the room the salary leaves.
    var seContrib = Math.max(0, Math.min(g + p, d.ympe) - Math.max(g, 3500));
    var seCpp = seContrib * rate * 2, seCpp2 = (band(g + p, d.ympe, d.yampe) - band(g, d.ympe, d.yampe)) * 0.08;
    var seQpip = qc ? Math.max(0, Math.min(g + p, d.qpip) - g) * 0.00764 : 0;
    var seDeduct = seContrib * (rate + 0.01) + seCpp2 + seQpip * 0.437;
    var taxable = Math.max(0, g + p - cppAdd - cpp2 - seDeduct - pos(extraDeduction));
    var credits = cppBase + seContrib * baseRate + ei + qpip;
    // Federal: the basic amount shrinks across the fourth bracket.
    var bpa = d.bpa - d.drop * Math.min(1, Math.max(0, taxable - d.from) / d.span);
    var fed = Math.max(0, bracketTax(taxable, d.fed) - 0.14 * (bpa + Math.min(d.job, g) + credits));
    if (qc) fed *= 1 - 0.165; // Québec abatement
    var prov;
    if (s.region === 'OTHER') prov = taxable * pos(s.regionRate) / 100;
    else {
      var P = d[s.region] || d.ON;
      prov = Math.max(0, bracketTax(taxable, P.br) - P.credit * (P.bpa + (qc ? 0 : credits)));
      if (!s.region || s.region === 'ON') prov += 0.20 * Math.max(0, prov - d.sur[0]) + 0.36 * Math.max(0, prov - d.sur[1]) + caOhp(taxable);
      if (qc && p > 0) prov += Math.min(150, Math.max(0, p - d.hsf[0]) * 0.01) + Math.min(850, Math.max(0, p - d.hsf[1]) * 0.01); // Health Services Fund on side profit
    }
    return { income: fed + prov, payroll: cpp + cpp2 + ei + qpip + seCpp + seCpp2 + seQpip, taxable: taxable, fed: fed, prov: prov };
  }
  var CA = {
    code: 'CA', currency: 'CAD', locale: { en: 'en-CA', de: 'de-DE' },
    year: { start: '2026-01-01', end: '2026-12-31', label: '2026' },
    get bands() { var d = T.CA[Y]; return [[0, 0, '0%'], [d.bpa, 0.14, '14%']].concat(d.fed.slice(1, 4).map(function (b) { return [b[0], b[1], (b[1] * 100).toFixed(1).replace('.0', '') + '%']; })); },
    bandsMax: 200000,
    regions: ['ON', 'BC', 'AB', 'QC', 'OTHER'], defaultRegion: 'ON',
    salary: function (g, s) { var r = caParts(g, 0, s, 0); return { tax: r.income, social: r.payroll, total: r.income + r.payroll }; },
    combined: function (g, side, s) { var r = caParts(g, side, s, 0); return r.income + r.payroll; },
    // Small supplier: $30,000 over four quarters; GST 5%, HST 13% in Ontario, GST + QST in Québec.
    salesTax: { rate: 0.13, threshold: 30000, metaRate: '5–15%' },
    salesTaxRate: function (s) { var P = CA_PROV[s && s.region]; return P ? P.vat : s && s.region === 'OTHER' ? 0.05 : 0.13; },
    instalments: { perYear: 4, likely: function (tax, net, ctx) { return tax > (ctx && ctx.settings && ctx.settings.region === 'QC' ? 1800 : 3000); } },
    // RRSP: 18% of last year's earned income up to the yearly limit; deductible against income tax only.
    retirement: { employerRate: 0, get cap() { return T.CA[Y].rrsp; }, deductible: true,
      used: function () { return 0; },
      capFor: function (g, side) { return Math.min(T.CA[Y].rrsp, 0.18 * (pos(g) + pos(side))); },
      saving: function (personal, marginal, g, side, s) {
        return Math.max(0, caParts(g, side, s, 0).income - caParts(g, side, s, personal).income);
      } },
    settings: [],
    keyDates: [
      { nominal: '2026-03-15', date: '2026-03-16', key: 'ca_inst', kind: 'tax', instalment: true },
      { date: '2026-04-30', key: 'ca_balance25', kind: 'tax' },
      { date: '2026-06-15', key: 'ca_inst', kind: 'tax', instalment: true },
      { date: '2026-06-15', key: 'ca_file25', kind: 'tax' },
      { date: '2026-09-15', key: 'ca_inst', kind: 'tax', instalment: true },
      { date: '2026-12-15', key: 'ca_inst', kind: 'tax', instalment: true },
      { date: '2027-03-01', next: '2028-02-29', key: 'ca_rrsp', kind: 'super' },
      { date: '2027-03-15', key: 'ca_inst', kind: 'tax', instalment: true },
      { date: '2027-04-30', key: 'ca_balance26', kind: 'tax' }
    ]
  };

  var list = { AU: AU, DE: DE, AT: AT, GB: GB, US: US, CA: CA };
  function get(code) { return list[code] || AU; }
  // Choose the calendar-year tables for a date. Countries whose year isn't the calendar year keep one table.
  function use(date) { var y = date ? +String(date).slice(0, 4) : FIRST; Y = Math.max(FIRST, Math.min(LAST, y || FIRST)); return Y; }
  // How many years past the built-in 2026 calendar each country's rates reach.
  function known(code) { return T[code] ? LAST - FIRST : 0; }
  return { use: use, known: known, tables: T, AU: AU, DE: DE, AT: AT, GB: GB, US: US, CA: CA, list: list, get: get, codes: ['AU', 'US', 'CA', 'GB', 'DE', 'AT'],
    _: { deEst: deEst, deSoli: deSoli, bracketTax: bracketTax, auTotal: auTotal, gbIncomeTax: gbIncomeTax, gbClass1: gbClass1, gbClass4: gbClass4,
      atTariff: atTariff, atSide: atSide, atTotal: atTotal, usParts: usParts, usSe: usSe, usFica: usFica, caParts: caParts, caOhp: caOhp } };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SwellCountries;
