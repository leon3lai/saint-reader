// Node.js: node --test tests/tts-pronunciation.test.cjs
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = join(__dirname, "..");
const dictionary = readFileSync(join(root, "tts-pronunciation.js"), "utf8");
const html = readFileSync(join(root, "assets", "reader-book.js"), "utf8");
const {createSpeechText,splitParts,endsScripture,GAP_SCRIPTURE,endsName,GAP_NAME}=require("../assets/reader-speech.js");

function loadReader({ key = "mesmin", withDictionary = true, instrument = false } = {}) {
  const sandbox = { window: {}, book: { dataset: { key } } };
  const calls = [];
  if (withDictionary) vm.runInNewContext(dictionary, sandbox);
  const apply = sandbox.window.SaintPronunciation?.apply;
  const pronounce = (text, slug) => {
    if (instrument) calls.push([text, slug]);
    return apply?.(text, slug);
  };
  return { ...createSpeechText(()=>sandbox.book.dataset.key,pronounce), apply, calls, sandbox };
}

function element(tagName, textContent, say, classes = []) {
  return {
    tagName, textContent,
    dataset: say === undefined ? {} : { say },
    classList: { contains: name => classes.includes(name) },
    nextElementSibling: null,
  };
}

test("shared words use Taiwan readings and leave unrelated words alone", () => {
  const { apply } = loadReader();
  assert.equal(apply("記載、著重、重見光明、身患重病、長大、長上"), "記再、酌眾、崇見光明、身患眾病、掌大、掌上");
  assert.equal(apply("朝聖、還俗、聖髑、司鐸、降生"), "潮聖、環俗、聖獨、司奪、匠生");
  assert.equal(apply("長期、長久、重複、重要、教友、彌撒、梅斯曼"), "長期、長久、重複、重要、教友、彌撒、梅斯曼");
  assert.equal(apply("長大"), "掌大");
});

test("book-specific rules apply only to the matching book and follow book switches", () => {
  const { sayFix, apply, sandbox } = loadReader();
  assert.equal(apply("著眾", "lucy"), "著眾");
  assert.equal(sayFix("著眾。"), "酌眾。");
  sandbox.book.dataset.key = "lucy";
  assert.equal(sayFix("著眾。"), "著眾。");
  assert.equal(apply("朝聖", "__proto__"), "潮聖");
});

test("reader uses speech-only paragraph without editing display text", () => {
  const { cleanSpeech } = loadReader();
  const p = element("P", "他重見光明。", "他崇見天主的光明。");
  assert.equal(cleanSpeech(p), "他崇見天主的光明。");
  assert.equal(p.textContent, "他重見光明。");
  assert.equal(cleanSpeech(element("P", "他重見光明。")), "他崇見光明。");
});

test("definition and card overrides use the same single conversion", () => {
  const { cleanSpeech, calls } = loadReader({ instrument: true });
  const term = element("DT", "聖髑");
  term.nextElementSibling = element("DD", "珍貴的記載", "這段記載");
  assert.equal(cleanSpeech(term), "聖獨：這段記再");
  assert.equal(calls.length, 1);
  const card = element("DIV", "原文", "聖髑", ["card"]);
  assert.equal(cleanSpeech(card), "聖獨");
  assert.equal(calls.length, 2);
});

test("existing scripture, date, foreign name conversion and fallback are retained", () => {
  const { sayFix } = loadReader();
  assert.equal(sayFix("路 12:11–12"), "《路加福音》十二章十一到十二節");
  assert.equal(sayFix("520年12月15日"), "五百二十年十二月十五日");
  assert.equal(sayFix("梅斯曼（Mesmin）長大了。"), "梅斯曼掌大了。");
  const fallback = loadReader({ withDictionary: false });
  assert.equal(fallback.sayFix("520年，他重見光明。"), "五百二十年，他重見光明。");
});

test("scripture reference remains a separate part followed by 500ms pause", () => {
  const parts = Array.from(splitParts("《路加福音》十二章十一到十二節：你們不要擔心。"));
  assert.equal(parts.length, 2);
  assert.ok(endsScripture.test(parts[0]));
  assert.equal(parts[1], "你們不要擔心。");
  assert.equal(GAP_SCRIPTURE, 500);
  const nameParts = Array.from(splitParts("塞爾萬（Serván）來自西班牙。"));
  assert.deepEqual(nameParts, ["塞爾萬（Serván）","來自西班牙。"]);
  assert.ok(endsName(nameParts[0]));
  assert.equal(GAP_NAME, 150);
  assert.match(html, /!endsScripture\.test\(tts\.parts\[tts\.pi\]\)/);
  assert.match(html, /endsScripture\.test\(prev\)\)later\(GAP_SCRIPTURE\)/);
});


test("narration retains a Latin-script gloss without changing the displayed biography", () => {
  const { cleanSpeech } = loadReader();
  const paragraph = element("P", "塞爾萬（Serván）來自西班牙。");
  assert.equal(cleanSpeech(paragraph), paragraph.textContent);
  assert.equal(cleanSpeech(element("P", "讀完（原文）後繼續。")), "讀完，原文，後繼續。");
});
