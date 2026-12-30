/* 聖人傳記朗讀發音字典（僅供語音，畫面與傳記原文不變）
 * 共用詞語放在 COMMON_WORDS，個別傳記放在 BOOK_WORDS 的 slug 下。
 * 使用完整詞語及同音、同調的替代字。先匹配最長詞，每次只替換一次。
 * 確認讀音再新增。不同讀音、不同語境的詞不應一律替換單字。
 * 臺灣「記載」讀 jì zài，教育部辭典：https://dict.revised.moe.edu.tw/dictView.jsp?ID=88697
 * 「著重」讀 zhuó zhòng；舊的梅斯曼段落另有「著眾」的朗讀文字。
 */
(function (root) {
  "use strict";
  const COMMON_WORDS = {
    "朝聖": "潮聖",
    "朝拜": "潮拜",
    "還願": "環願",
    "省察": "醒察",
    "調停": "條停",
    "沒收": "莫收",
    "處死": "楚死",
    "處決": "楚決",
    "處罰": "楚罰",
    "判處": "判楚",
    "處境": "楚境",
    "傳記": "撰記",
    "看守": "刊守",
    "不禁": "不今",
    "將領": "匠領",
    "率軍": "帥軍",
    "長上": "掌上",
    "喜好": "喜耗",
    "重創": "眾瘡",
    "行奇蹟": "形奇蹟",
    "著名": "助名",
    "著作": "助作",
    "記載": "記再",
    "敬重": "敬眾",
    "重見": "崇見",
    "重新": "崇新",
    "重建": "崇建",
    "加重": "加眾",
    "重病": "眾病",
    "病重": "病眾",
    "著重": "酌眾",
    "長大": "掌大",
    "年長": "年掌",
    "成長": "成掌",
    "長者": "掌者",
    "長老": "掌老",
    "還俗": "環俗",
    "歸還": "歸環",
    "還債": "環債",
    "奉還": "奉環",
    "降生": "匠生",
    "降臨": "匠臨",
    "降福": "匠福",
    "投降": "投詳",
    "行走": "形走",
    "行善": "形善",
    "聖髑": "聖獨",
    "司鐸": "司奪",
  };
  const BOOK_WORDS = {
    mesmin: {
      "著眾": "酌眾", // 相容梅斯曼既有的 data-say 段落。
    },
    // 新書可加入 slug: { "需要修正的詞語": "同音朗讀文字" }。
  };

  const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const cache = new Map();
  function rulesFor(bookKey) {
    const key = Object.prototype.hasOwnProperty.call(BOOK_WORDS, bookKey) ? bookKey : "";
    if (cache.has(key)) return cache.get(key);
    const words = Object.assign(Object.create(null), COMMON_WORDS, key ? BOOK_WORDS[key] : {});
    const keys = Object.keys(words).filter(Boolean).sort((a, b) => b.length - a.length);
    const pattern = keys.length ? new RegExp(keys.map(escapeRegExp).join("|"), "g") : null;
    const rules = { words, pattern };
    cache.set(key, rules);
    return rules;
  }

  function apply(text, bookKey) {
    if (typeof text !== "string" || !text) return text;
    const { words, pattern } = rulesFor(bookKey);
    return pattern ? text.replace(pattern, match => words[match]) : text;
  }
  root.SaintPronunciation = Object.freeze({ apply });
})(typeof window !== "undefined" ? window : globalThis);
