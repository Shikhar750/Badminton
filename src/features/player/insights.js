import { inT1, inMatch, getResult } from "../../utils/match.js";
import { escAttr } from "../../utils/dom.js";

export var INSIGHT_MIN_COMPARE = 5;
export var INSIGHT_MIN_STREAK_GAMES = 3;
export var INSIGHT_MIN_FORMAT = 5;

function getPartnerFor(s, n) {
  if (inT1(s, n)) {
    var mate = s.t1p1 === n ? s.t1p2 : s.t1p1;
    return mate && mate !== "undefined" ? mate : null;
  }
  if ([s.t2p1, s.t2p2].indexOf(n) > -1) {
    var mate2 = s.t2p1 === n ? s.t2p2 : s.t2p1;
    return mate2 && mate2 !== "undefined" ? mate2 : null;
  }
  return null;
}

function getOpponentsFor(s, n) {
  if (inT1(s, n)) return [s.t2p1, s.t2p2].filter(function(x) { return x && x !== "undefined"; });
  if ([s.t2p1, s.t2p2].indexOf(n) > -1) return [s.t1p1, s.t1p2].filter(function(x) { return x && x !== "undefined"; });
  return [];
}

function sessionGameResults(s, name) {
  if (!inMatch(s, name)) return [];
  var onT1 = inT1(s, name);
  if (s.scores && s.scores.length) {
    return s.scores.map(function(sc) {
      var mine = onT1 ? Number(sc.t1) : Number(sc.t2);
      var theirs = onT1 ? Number(sc.t2) : Number(sc.t1);
      return mine > theirs ? "W" : mine < theirs ? "L" : "D";
    });
  }
  var mine = onT1 ? Number(s.t1wins) : Number(s.t2wins);
  var theirs = onT1 ? Number(s.t2wins) : Number(s.t1wins);
  var out = [];
  var i;
  for (i = 0; i < mine; i++) out.push("W");
  for (i = 0; i < theirs; i++) out.push("L");
  if (!out.length) {
    var sessionResult = getResult(s, name);
    if (sessionResult) out.push(sessionResult);
  }
  return out;
}

function matchWinRate(matches, name) {
  var w = 0, l = 0;
  matches.forEach(function(s) {
    var r = getResult(s, name);
    if (r === "W") w++;
    else if (r === "L") l++;
  });
  var tot = w + l;
  return { won: w, lost: l, total: tot, rate: tot ? (w / tot) * 100 : null };
}

function trailingGameStreak(results, want) {
  var count = 0;
  for (var i = results.length - 1; i >= 0; i--) {
    if (results[i] === "D") break;
    if (results[i] === want) count++;
    else break;
  }
  return count;
}

function longestGameStreak(results, want) {
  var best = 0, cur = 0;
  results.forEach(function(r) {
    if (r === want) { cur++; if (cur > best) best = cur; }
    else if (r !== "D") cur = 0;
    else cur = 0;
  });
  return best;
}

function flattenGameResults(matches, name, opponentFilter) {
  var out = [];
  matches.forEach(function(s) {
    if (opponentFilter) {
      var opps = getOpponentsFor(s, name);
      if (opps.indexOf(opponentFilter) === -1) return;
    }
    sessionGameResults(s, name).forEach(function(r) { out.push(r); });
  });
  return out;
}

function insightCard(tone, icon, category, stat, desc) {
  return {
    tone: tone,
    icon: icon,
    category: category,
    stat: stat,
    desc: desc
  };
}

function buildStreakInsight(name, periodMatches, isSelf) {
  var opponents = {};
  periodMatches.forEach(function(s) {
    getOpponentsFor(s, name).forEach(function(o) { opponents[o] = true; });
  });
  var best = null;
  Object.keys(opponents).forEach(function(opp) {
    var games = flattenGameResults(periodMatches, name, opp);
    if (games.length < INSIGHT_MIN_STREAK_GAMES) return;
    var recent = trailingGameStreak(games, "W");
    var longest = longestGameStreak(games, "W");
    var pick = recent >= INSIGHT_MIN_STREAK_GAMES ? { count: recent, kind: "recent" } :
      (longest >= INSIGHT_MIN_STREAK_GAMES + 2 ? { count: longest, kind: "longest" } : null);
    if (!pick) return;
    var score = pick.count + (pick.kind === "recent" ? 0.5 : 0);
    if (!best || score > best.score) {
      best = { opponent: opp, count: pick.count, kind: pick.kind, games: games.length, score: score };
    }
  });
  var allGames = flattenGameResults(periodMatches, name, null);
  if (allGames.length >= INSIGHT_MIN_STREAK_GAMES) {
    var recentAll = trailingGameStreak(allGames, "W");
    if (recentAll >= INSIGHT_MIN_STREAK_GAMES && (!best || recentAll + 0.6 > best.score)) {
      var subj = isSelf ? "You've" : name + " has";
      return insightCard(
        "positive",
        "🔥",
        "Winning streak",
        recentAll + " consecutive wins",
        subj + " won the last " + recentAll + " individual games logged in this period (" + allGames.length + " games total)."
      );
    }
  }
  if (!best) return null;
  var label = best.kind === "recent" ? "Active streak" : "Best run";
  var subj2 = isSelf ? "You" : name;
  return insightCard(
    "positive",
    "🔥",
    "Winning streak",
    best.count + " wins vs " + best.opponent,
    label + " — " + subj2 + " won " + best.count + " games in a row against " + best.opponent + " (" + best.games + " H2H games in period)."
  );
}

function buildToughestMatchupInsight(name, periodMatches) {
  var overall = matchWinRate(periodMatches, name);
  if (overall.total < INSIGHT_MIN_COMPARE) return null;
  var opponents = {};
  periodMatches.forEach(function(s) {
    getOpponentsFor(s, name).forEach(function(o) { opponents[o] = true; });
  });
  var worst = null;
  Object.keys(opponents).forEach(function(opp) {
    var vs = periodMatches.filter(function(s) { return getOpponentsFor(s, name).indexOf(opp) > -1; });
    var st = matchWinRate(vs, name);
    if (st.total < INSIGHT_MIN_COMPARE) return;
    var gap = overall.rate - st.rate;
    if (gap < 8) return;
    if (!worst || st.rate < worst.rate || (st.rate === worst.rate && gap > worst.gap)) {
      worst = { opponent: opp, rate: st.rate, total: st.total, gap: gap };
    }
  });
  if (!worst) return null;
  return {
    opponent: worst.opponent,
    card: insightCard(
      "negative",
      "🎯",
      "Toughest matchup",
      Math.round(overall.rate) + "% → " + Math.round(worst.rate) + "%",
      "Overall vs " + worst.opponent + " · " + worst.total + " matches"
    )
  };
}

function buildBestFormatInsight(name, periodMatches) {
  var w21 = 0, l21 = 0, w11 = 0, l11 = 0;
  periodMatches.forEach(function(s) {
    var r = getResult(s, name);
    if (r === "D") return;
    if ((s.gameType || "21") === "11") {
      if (r === "W") w11++; else l11++;
    } else {
      if (r === "W") w21++; else l21++;
    }
  });
  var t21 = w21 + l21, t11 = w11 + l11;
  if (t21 < INSIGHT_MIN_FORMAT || t11 < INSIGHT_MIN_FORMAT) return null;
  var r21 = Math.round((w21 / t21) * 100);
  var r11 = Math.round((w11 / t11) * 100);
  if (Math.abs(r21 - r11) < 8) return null;
  var better21 = r21 > r11;
  var tone = better21 ? "positive" : (r11 > r21 ? "positive" : "neutral");
  return insightCard(
    tone,
    "🏸",
    "Best game format",
    "11pt: " + r11 + "% · 21pt: " + r21 + "%",
    "Stronger in " + (better21 ? "21pt" : "11pt") + " (" + (better21 ? t21 : t11) + " matches) vs " + (better21 ? "11pt" : "21pt") + " (" + (better21 ? t11 : t21) + " matches)."
  );
}

function buildBestTeammateInsight(name, periodMatches) {
  var byPartner = {};
  periodMatches.forEach(function(s) {
    var partner = getPartnerFor(s, name);
    if (!partner) return;
    var r = getResult(s, name);
    if (r === "D") return;
    if (!byPartner[partner]) byPartner[partner] = { w: 0, l: 0 };
    if (r === "W") byPartner[partner].w++;
    else byPartner[partner].l++;
  });
  var best = null;
  Object.keys(byPartner).forEach(function(p) {
    var row = byPartner[p];
    var tot = row.w + row.l;
    if (tot < INSIGHT_MIN_COMPARE) return;
    var rate = (row.w / tot) * 100;
    if (!best || rate > best.rate || (rate === best.rate && tot > best.total)) {
      best = { partner: p, w: row.w, l: row.l, total: tot, rate: rate };
    }
  });
  if (!best) return null;
  return insightCard(
    "win",
    "🤝",
    "Best teammate",
    Math.round(best.rate) + "% with " + best.partner,
    best.w + "W — " + best.l + "L · " + best.total + " doubles matches"
  );
}

function buildConsistencyInsight(name, periodMatches) {
  if (periodMatches.length < INSIGHT_MIN_COMPARE) return null;
  var last = periodMatches.slice(-10);
  var st = matchWinRate(last, name);
  if (st.total < 3) return null;
  var rate = Math.round(st.rate);
  var prev = periodMatches.length > 10 ? matchWinRate(periodMatches.slice(-20, -10), name) : null;
  var trend = "flat";
  var trendWord = "holding steady";
  if (prev && prev.total >= 3) {
    var prevRate = prev.rate;
    if (rate - prevRate >= 12) { trend = "positive"; trendWord = "trending up"; }
    else if (prevRate - rate >= 12) { trend = "negative"; trendWord = "trending down"; }
  }
  var tone = trend === "negative" ? "negative" : (rate >= 55 ? "positive" : "neutral");
  return insightCard(
    tone,
    "📊",
    "Recent form",
    st.won + "W — " + st.lost + "L · " + rate + "%",
    "Last " + st.total + " matches in this period · " + trendWord + (prev && prev.total >= 3 ? " vs prior 10." : ".")
  );
}

function buildWeaknessInsight(name, periodMatches, skipOpponent) {
  var overall = matchWinRate(periodMatches, name);
  if (overall.total < INSIGHT_MIN_COMPARE) return null;
  var candidates = [];

  var w21 = 0, l21 = 0, w11 = 0, l11 = 0;
  periodMatches.forEach(function(s) {
    var r = getResult(s, name);
    if (r === "D") return;
    if ((s.gameType || "21") === "11") { if (r === "W") w11++; else l11++; }
    else { if (r === "W") w21++; else l21++; }
  });
  var t21 = w21 + l21, t11 = w11 + l11;
  if (t21 >= INSIGHT_MIN_FORMAT && t11 >= INSIGHT_MIN_FORMAT) {
    var r21 = (w21 / t21) * 100, r11 = (w11 / t11) * 100;
    var weaker = r21 < r11 ? { label: "21pt", rate: r21, n: t21 } : { label: "11pt", rate: r11, n: t11 };
    var stronger = r21 < r11 ? r11 : r21;
    if (stronger - weaker.rate >= 12) {
      candidates.push({
        gap: stronger - weaker.rate,
        card: insightCard(
          "negative",
          "⚠️",
          "Biggest weakness",
          Math.round(weaker.rate) + "% in " + weaker.label,
          "Weaker than your " + (weaker.label === "21pt" ? "11pt" : "21pt") + " rate in this period · " + weaker.n + " matches"
        )
      });
    }
  }

  var byPartner = {};
  periodMatches.forEach(function(s) {
    var partner = getPartnerFor(s, name);
    if (!partner) return;
    var r = getResult(s, name);
    if (r === "D") return;
    if (!byPartner[partner]) byPartner[partner] = { w: 0, l: 0 };
    if (r === "W") byPartner[partner].w++; else byPartner[partner].l++;
  });
  Object.keys(byPartner).forEach(function(p) {
    var row = byPartner[p];
    var tot = row.w + row.l;
    if (tot < INSIGHT_MIN_COMPARE) return;
    var rate = (row.w / tot) * 100;
    var gap = overall.rate - rate;
    if (gap < 15) return;
    candidates.push({
      gap: gap,
      card: insightCard(
        "negative",
        "⚠️",
        "Biggest weakness",
        Math.round(rate) + "% with " + p,
        "Below your " + Math.round(overall.rate) + "% overall · " + tot + " doubles matches"
      )
    });
  });

  if (!candidates.length) return null;
  if (skipOpponent) {
    candidates = candidates.filter(function(c) {
      return c.card.stat.indexOf(skipOpponent) === -1 && c.card.desc.indexOf(skipOpponent) === -1;
    });
  }
  if (!candidates.length) return null;
  candidates.sort(function(a, b) { return b.gap - a.gap; });
  return candidates[0].card;
}

function pickInsights(name, periodMatches, isSelf) {
  var picked = [];
  var usedCategories = {};

  function add(card) {
    if (!card || picked.length >= 4) return;
    if (usedCategories[card.category]) return;
    usedCategories[card.category] = true;
    picked.push(card);
  }

  var streak = buildStreakInsight(name, periodMatches, isSelf);
  add(streak);

  var toughest = buildToughestMatchupInsight(name, periodMatches);
  add(toughest ? toughest.card : null);
  add(buildWeaknessInsight(name, periodMatches, toughest ? toughest.opponent : null));

  add(buildBestFormatInsight(name, periodMatches));

  if (picked.length < 4) add(buildBestTeammateInsight(name, periodMatches));
  if (picked.length < 4) add(buildConsistencyInsight(name, periodMatches));

  return picked;
}

function insightRowColorVariant(card) {
  if (card.category === "Winning streak") return "orange";
  if (card.category === "Toughest matchup" || card.category === "Biggest weakness") return "red";
  if (card.category === "Best teammate") return "green";
  if (card.category === "Best game format" || card.category === "Recent form") return "purple";
  return "purple";
}

function renderInsightRowHTML(card, isLast) {
  var color = insightRowColorVariant(card);
  return '<div class="insight-row insight-row--' + color + '">' +
    '<div class="insight-row-icon" aria-hidden="true">' + card.icon + "</div>" +
    '<div class="insight-row-body">' +
      '<div class="insight-row-title">' + escAttr(card.category) + "</div>" +
      '<div class="insight-row-stat">' + escAttr(card.stat) + "</div>" +
      '<div class="insight-row-sub">' + escAttr(card.desc) + "</div>" +
    "</div></div>" +
    (isLast ? "" : '<div class="insight-row-divider" aria-hidden="true"></div>');
}

export function buildPlayerInsightsSectionHTML(name, periodMatches, periodLabel, isSelf) {
  if (!periodMatches.length) return "";
  var cards = pickInsights(name, periodMatches, isSelf);
  if (!cards.length) return "";
  var title = isSelf
    ? "YOUR " + periodLabel.toUpperCase() + " INSIGHTS"
    : (name.toUpperCase() + "'S " + periodLabel.toUpperCase() + " INSIGHTS");
  var rows = cards.map(function(card, i) {
    return renderInsightRowHTML(card, i === cards.length - 1);
  }).join("");
  return '<div class="insights-widget" role="region" aria-label="' + escAttr(title) + '">' +
    '<div class="insights-widget-hdr">' +
      '<span class="insights-widget-title">' + escAttr(title) + "</span>" +
      '<span class="insights-widget-count">' + cards.length + "</span>" +
    "</div>" +
    '<div class="insights-widget-rows">' + rows + "</div>" +
  "</div>";
}