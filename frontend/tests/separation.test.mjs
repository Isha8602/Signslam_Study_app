import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
const require = createRequire(import.meta.url);
const ts = require('../node_modules/typescript/lib/typescript.js');
const root = new URL('../src/', import.meta.url);
async function loadConfig(file) {
  const source = await readFile(new URL(`config/${file}.ts`, root), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, require, Math, Date, Set, Object, String, Number, Array });
  return module.exports;
}

async function loadStoreModule(file, clock, xpLog) {
  const source = await readFile(new URL(`lib/${file}.ts`, root), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  let state;
  const storeHook = selector => selector ? selector(state) : state;
  storeHook.getState = () => state;
  storeHook.setState = patch => { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; };
  const fakeCreate = () => initializer => {
    const set = patch => { const next = typeof patch === 'function' ? patch(state) : patch; if (next !== state) state = { ...state, ...next }; };
    const get = () => state;
    state = initializer(set, get, storeHook);
    return storeHook;
  };
  const modules = {
    zustand: { create: fakeCreate },
    'zustand/middleware': { persist: initializer => initializer, createJSONStorage: () => ({}) },
    '../config/learningWords': await loadConfig('learningWords'),
    '../config/dailyWords': await loadConfig('dailyWords'),
    '../config/recognition': await loadConfig('recognition'),
    '../types': {},
    './acceptTypes': {},
    './globalStore': { useGlobalStore: { getState: () => ({ addXP: (source, amount) => xpLog.push([source, amount]), addBadges: () => {} }) } },
    './legacyProgress': { readLegacyProgress: () => ({}) },
    '../recognition/acceptRule': await loadSourceModule('recognition/acceptRule', clock),
  };
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, require: name => { if (!(name in modules)) throw new Error(`Unhandled store dependency: ${name}`); return modules[name]; }, performance: { now: () => clock.value }, console, Math, Date, Set, Object, String, Number, Array, Map, JSON });
  return module.exports;
}
async function loadSourceModule(file, clock) {
  const source = await readFile(new URL(`${file}.ts`, root), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const recognition = await loadConfig('recognition');
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, require: name => name === '../config/recognition' ? recognition : {}, performance: { now: () => clock.value } });
  return module.exports;
}

test('learning and daily word pools never overlap and their configs are isolated', async () => {
  const learning = await loadConfig('learningWords');
  const daily = await loadConfig('dailyWords');
  const learningWords = [...learning.LEARNING_EASY, ...learning.LEARNING_MEDIUM].map(word => word.toUpperCase());
  const dailyWords = Object.values(daily.DAILY_WORDS).flat().map(word => word.toUpperCase());
  assert.deepEqual(learningWords.filter(word => dailyWords.includes(word)), []);
  const learningSource = await readFile(new URL('config/learningWords.ts', root), 'utf8');
  const dailySource = await readFile(new URL('config/dailyWords.ts', root), 'utf8');
  assert.doesNotMatch(learningSource, /from ['"].*dailyWords/);
  assert.doesNotMatch(dailySource, /from ['"].*learningWords/);
});
test('daily selection, seeded sets, and random words only use dailyWords config', async () => {
  const dailySource = await readFile(new URL('config/dailyWords.ts', root), 'utf8');
  const dailyStore = await readFile(new URL('lib/dailyStore.ts', root), 'utf8');
  const learningSource = await readFile(new URL('config/learningWords.ts', root), 'utf8');
  assert.match(dailySource, /getDailyWords[\s\S]*DAILY_WORDS/);
  assert.match(dailySource, /chooseRandomWord[\s\S]*DAILY_WORDS/);
  assert.match(dailyStore, /from ['"]\.\.\/config\/dailyWords['"]/);
  assert.doesNotMatch(learningSource, /getDailyWords|chooseRandomWord|DAILY_WORDS/);
  const daily = await loadConfig('dailyWords');
  const history = [];
  for (let offset = 0; offset < 7; offset++) {
    const date = new Date(2026, 0, offset + 1, 12);
    const words = daily.getDailyWords(date, history.flatMap(entry => entry.words));
    assert.equal(words.length, 5);
    assert.equal(words.filter(word => history.some(entry => entry.words.includes(word))).length, 0);
    history.push({ date, words });
  }
  const random = daily.chooseRandomWord('mixed', history.flatMap(entry => entry.words));
  assert.ok(random === null || Object.values(daily.DAILY_WORDS).flat().includes(random));
});
test('learning and daily progress persist independently and migrations filter foreign words', async () => {
  const learning = await readFile(new URL('lib/learningStore.ts', root), 'utf8');
  const daily = await readFile(new URL('lib/dailyStore.ts', root), 'utf8');
  assert.match(learning, /name: 'signslam-learning', version: 2/);
  assert.match(daily, /name: 'signslam-daily', version: 2/);
  assert.match(learning, /learningWords\.has\(old\.currentWord\)/);
  assert.match(daily, /!learning\.has\(word\)/);
  assert.doesNotMatch(learning, /from ['"].*dailyStore/);
  assert.doesNotMatch(daily, /from ['"].*learningStore/);
});

test('finishing a Learning Hub word leaves dailyStore unchanged and finishing a Daily word leaves learningStore unchanged', async () => {
  const clock = { value: 10_000 };
  const xpLog = [];
  const learning = (await loadStoreModule('learningStore', clock, xpLog)).useLearningStore;
  const daily = (await loadStoreModule('dailyStore', clock, xpLog)).useDailyStore;
  const evidence = (context, target) => ({ context, cameraStatus: 'live', videoReadyState: 4, frameId: clock.value, frameAt: clock.value - 1, handVisible: true, landmarkCount: 21, handednessScore: 1, target, targetProbability: 1, top3: [{ letter: target, confidence: 1 }], holdMs: 10_000, consecutiveHandFrames: 8 });
  const dailySnapshot = () => ({ currentWord: daily.getState().currentWord, letterIndex: daily.getState().letterIndex, completedWords: [...daily.getState().completedWords], dailyWords: [...daily.getState().dailyWords] });
  const learningSnapshot = () => ({ currentWord: learning.getState().currentWord, currentWordIndex: learning.getState().currentWordIndex, completedWords: [...learning.getState().completedWords], currentLessonId: learning.getState().currentLessonId, currentLetterIndex: learning.getState().currentLetterIndex });

  daily.getState().startWord('GOODBYE', false, 'daily');
  daily.getState().setStatus('waiting');
  const untouchedDaily = dailySnapshot();
  learning.getState().startWordLesson('HELLO');
  let previous = ''; for (const letter of 'HELLO') { if (letter === previous) learning.getState().releasePose(); clock.value += 500; assert.equal(learning.getState().acceptLetter(evidence('learning-word', letter)), true); previous = letter; }
  assert.deepEqual(dailySnapshot(), untouchedDaily);
  assert.deepEqual([...learning.getState().completedWords], ['HELLO']);

  const untouchedLearning = learningSnapshot();
  daily.getState().startWord('GOODBYE', false, 'daily');
  daily.getState().setStatus('waiting');
  previous = ''; for (const letter of 'GOODBYE') { if (letter === previous) daily.getState().releasePose(); clock.value += 500; assert.equal(daily.getState().acceptLetter(evidence('daily-word', letter)), true); previous = letter; }
  assert.deepEqual(learningSnapshot(), untouchedLearning);
  assert.deepEqual([...daily.getState().completedWords], ['GOODBYE']);
  assert.ok(xpLog.some(([source]) => source === 'learning'));
  assert.ok(xpLog.some(([source]) => source === 'daily'));
});

test('recognition clears smoothing state when its target or active screen changes', async () => {
  const hook = await readFile(new URL('lib/useSignRecognition.ts', root), 'utf8');
  const camera = await readFile(new URL('components/CameraStage.tsx', root), 'utf8');
  assert.match(hook, /useEffect\(\(\) => \{[\s\S]*?motionRef\.current\.reset\(\)[\s\S]*?votesRef\.current = \[\][\s\S]*?\}, \[target, resetKey\]\)/);
  assert.match(camera, /const screenContext = wordMode \? 'daily' : 'learning'/);
  assert.match(camera, /\$\{screenContext\}:\$\{roundKey\}/);
});
