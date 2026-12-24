const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");

// Staff notification sound: the real decision function and audio engine, with stubbed imports and a
// recording AudioContext. No browser, network, session or database.
const root = path.resolve(__dirname, "..");

function load(file, overrides = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (name) => (name in overrides ? overrides[name] : {}),
    Date,
    Number,
    Math,
  });
  return module.exports;
}

const { nextSoundState } = load("src/hooks/useNotificationSound.ts", {
  react: {},
  "@tanstack/react-query": {},
});
const at = (minute) => `2026-10-12T06:${String(minute).padStart(2, "0")}:00+00:00`;
const poll = (state, over) => {
  const input = {
    session: "admin:a@x:1",
    enabled: true,
    now: 1000,
    error: false,
    dataUpdatedAt: 2000,
    data: { newestAt: at(10), newestUnreadAt: at(10) },
    ...over,
  };
  return nextSoundState(state, input);
};

test("sound: first fresh poll is a silent baseline; stale cache before opt-in is ignored", () => {
  let r = poll(null, { dataUpdatedAt: 999 });
  assert.equal(r.play, false);
  assert.equal(r.state.ready, false, "a poll finished before activation cannot set the baseline");
  r = poll(r.state, {});
  assert.equal(r.play, false, "existing unread rows never play");
  assert.equal(r.state.ready, true);
  assert.equal(poll(null, { enabled: false }).state, null, "disabled keeps no state");
});

test("sound: one tone per new unread delivery, none for re-marked, restored or read rows", () => {
  let s = poll(null, {}).state;
  let r = poll(s, { dataUpdatedAt: 3000, data: { newestAt: at(12), newestUnreadAt: at(12) } });
  assert.equal(r.play, true, "newer unread notification plays");
  s = r.state;
  r = poll(s, { dataUpdatedAt: 4000, data: { newestAt: at(12), newestUnreadAt: at(12) } });
  assert.equal(r.play, false, "repeated poll does not replay");
  r = poll(r.state, { dataUpdatedAt: 5000, data: { newestAt: at(12), newestUnreadAt: at(5) } });
  assert.equal(r.play, false, "an older row marked unread or restored is silent");
  r = poll(r.state, { dataUpdatedAt: 6000, data: { newestAt: at(14), newestUnreadAt: at(12) } });
  assert.equal(r.play, false, "a new row already read elsewhere is silent");
  r = poll(r.state, { dataUpdatedAt: 7000, data: { newestAt: at(11), newestUnreadAt: at(11) } });
  assert.equal(r.play, false, "deleting the newest row never lowers the baseline");
});

test("sound: failures keep the baseline; account change and re-opt-in start silent", () => {
  let s = poll(null, {}).state;
  let r = poll(s, { error: true, dataUpdatedAt: 3000, data: undefined });
  assert.equal(r.play, false, "failed read is silent");
  assert.equal(r.state.baseline, s.baseline, "baseline retained through the error");
  r = poll(r.state, { dataUpdatedAt: 4000, data: { newestAt: at(13), newestUnreadAt: at(13) } });
  assert.equal(r.play, true, "next successful poll still detects the delivery");
  r = poll(r.state, {
    session: "admin:b@x:2",
    now: 5000,
    dataUpdatedAt: 6000,
    data: { newestAt: at(20), newestUnreadAt: at(20) },
  });
  assert.equal(r.play, false, "another account's first poll is a baseline, not a delivery");
  assert.equal(r.state.session, "admin:b@x:2");
  const off = poll(r.state, { enabled: false });
  r = poll(off.state, {
    now: 7000,
    dataUpdatedAt: 8000,
    data: { newestAt: at(25), newestUnreadAt: at(25) },
  });
  assert.equal(r.play, false, "re-enabling starts from a fresh silent baseline");
});

test("sound: audio engine plays only after a gesture unlock, in a visible tab", () => {
  const calls = [];
  class FakeContext {
    constructor() {
      this.state = "suspended";
      this.currentTime = 1;
      this.destination = {};
      calls.push("create");
    }
    resume() {
      this.state = "running";
      calls.push("resume");
      return Promise.resolve();
    }
    close() {
      calls.push("close");
      return Promise.resolve();
    }
    createOscillator() {
      const node = {
        frequency: { setValueAtTime() {} },
        connect: (n) => n,
        start: () => calls.push("start"),
        stop() {},
      };
      return node;
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect: (n) => n,
      };
    }
  }
  const { createNotificationAudio, notificationAudioSupported } = load(
    "src/lib/notificationAudio.ts",
  );
  const doc = { visibilityState: "visible" };
  assert.equal(notificationAudioSupported({ document: doc }), false);
  assert.equal(createNotificationAudio({ document: doc }), null, "unsupported browser: no engine");
  const audio = createNotificationAudio({ document: doc, AudioContext: FakeContext });
  assert.equal(audio.play(), false, "no tone before a user gesture");
  assert.deepEqual(calls, []);
  audio.unlock();
  assert.deepEqual(calls, ["create", "resume"]);
  assert.equal(audio.play(), true);
  assert.equal(calls.filter((c) => c === "start").length, 1);
  doc.visibilityState = "hidden";
  assert.equal(audio.play(), false, "hidden tab stays silent");
  audio.close();
  assert.equal(audio.play(), false, "closed engine stays silent");
});
