const STORAGE_KEY = "chang-prompt-library-cache-v1";
const SETTINGS_KEY = "chang-supabase-settings-v1";
const PBKDF2_ITERATIONS = 250000;

const starterPrompts = [
  {
    id: crypto.randomUUID(),
    title: "会议纪要整理",
    category: "办公",
    tags: ["会议", "总结", "待办"],
    scenario: "把会议录音转写或零散记录整理成清晰纪要",
    content:
      "请根据我提供的会议内容，整理一份结构清晰的会议纪要。\n\n要求：\n1. 提炼会议主题和背景。\n2. 按议题归纳关键讨论点。\n3. 单独列出已确认的结论。\n4. 输出待办事项表格，包含负责人、任务、截止时间、优先级。\n5. 如果信息缺失，请用“待确认”标注。\n\n会议内容：\n{{会议内容}}",
    updatedAt: Date.now()
  },
  {
    id: crypto.randomUUID(),
    title: "文章改写成小红书风格",
    category: "写作",
    tags: ["改写", "小红书", "内容"],
    scenario: "把普通说明文改成更适合社交平台发布的文案",
    content:
      "请把下面的内容改写成小红书风格文案。\n\n要求：\n1. 标题要具体、有记忆点，但不要夸张。\n2. 开头 3 秒内说明痛点或收益。\n3. 正文分段短、节奏轻快。\n4. 保留原文事实，不编造经历。\n5. 最后给出 5 个相关标签。\n\n原文：\n{{原文}}",
    updatedAt: Date.now() - 1000
  },
  {
    id: crypto.randomUUID(),
    title: "代码 Review 清单",
    category: "编程",
    tags: ["代码", "审查", "质量"],
    scenario: "让 AI 帮忙检查一段代码是否有明显风险",
    content:
      "请用资深工程师的视角 review 下面的代码。\n\n重点关注：\n1. 可能导致线上错误的 bug。\n2. 边界条件和异常处理。\n3. 安全、性能和可维护性风险。\n4. 命名、结构和重复逻辑。\n5. 是否需要补充测试。\n\n输出格式：\n- 先列问题，按严重程度排序。\n- 每个问题说明原因和建议修改方向。\n- 如果没有明显问题，请明确说明剩余风险。\n\n代码：\n{{代码}}",
    updatedAt: Date.now() - 2000
  }
];

let prompts = [];
let activeId = null;
let searchMode = "keyword";
let activeTag = "";
let syncTimer = null;
let syncState = {
  unlocked: false,
  password: "",
  libraryId: "",
  settings: loadSettings(),
  cloudReady: false
};

const nodes = {
  tabs: document.querySelectorAll(".tab"),
  searchInput: document.querySelector("#searchInput"),
  intentInput: document.querySelector("#intentInput"),
  clearSearchBtn: document.querySelector("#clearSearchBtn"),
  quickTags: document.querySelector("#quickTags"),
  promptList: document.querySelector("#promptList"),
  resultCount: document.querySelector("#resultCount"),
  form: document.querySelector("#promptForm"),
  title: document.querySelector("#titleField"),
  category: document.querySelector("#categoryField"),
  tags: document.querySelector("#tagsField"),
  scenario: document.querySelector("#scenarioField"),
  content: document.querySelector("#contentField"),
  copyBtn: document.querySelector("#copyBtn"),
  duplicateBtn: document.querySelector("#duplicateBtn"),
  deleteBtn: document.querySelector("#deleteBtn"),
  newBtn: document.querySelector("#newBtn"),
  saveState: document.querySelector("#saveState"),
  exportBtn: document.querySelector("#exportBtn"),
  importInput: document.querySelector("#importInput"),
  template: document.querySelector("#promptCardTemplate"),
  lockScreen: document.querySelector("#lockScreen"),
  unlockForm: document.querySelector("#unlockForm"),
  password: document.querySelector("#passwordField"),
  unlockState: document.querySelector("#unlockState"),
  lockBtn: document.querySelector("#lockBtn"),
  syncSettingsBtn: document.querySelector("#syncSettingsBtn"),
  settingsDialog: document.querySelector("#settingsDialog"),
  settingsForm: document.querySelector("#settingsForm"),
  supabaseUrl: document.querySelector("#supabaseUrlField"),
  supabaseKey: document.querySelector("#supabaseKeyField"),
  saveSettingsBtn: document.querySelector("#saveSettingsBtn"),
  clearSettingsBtn: document.querySelector("#clearSettingsBtn")
};

function loadSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      url: parsed.url || "",
      anonKey: parsed.anonKey || ""
    };
  } catch {
    return { url: "", anonKey: "" };
  }
}

function saveSettings(settings) {
  syncState.settings = settings;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  syncState.cloudReady = hasCloudSettings();
}

function hasCloudSettings() {
  return Boolean(syncState.settings.url && syncState.settings.anonKey);
}

function loadCachedPrompts(libraryId) {
  const legacy = localStorage.getItem("prompt-notes-library-v1");
  const raw = localStorage.getItem(`${STORAGE_KEY}:${libraryId}`) || legacy;
  if (!raw) return starterPrompts;

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : starterPrompts;
  } catch {
    return starterPrompts;
  }
}

function cachePrompts() {
  if (!syncState.libraryId) return;
  localStorage.setItem(`${STORAGE_KEY}:${syncState.libraryId}`, JSON.stringify(prompts));
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[，。！？、；：]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value) {
  const normalized = normalize(value);
  const words = normalized.match(/[a-z0-9_-]+|[\u4e00-\u9fa5]{1,4}/g) || [];
  const chineseChars = [...normalized].filter((char) => /[\u4e00-\u9fa5]/.test(char));
  return [...new Set([...words, ...chineseChars])].filter((word) => word.length > 0);
}

function promptHaystack(prompt) {
  return normalize([
    prompt.title,
    prompt.category,
    prompt.scenario,
    prompt.tags?.join(" "),
    prompt.content
  ].join(" "));
}

function scorePrompt(prompt, query) {
  const haystack = promptHaystack(prompt);
  const tokens = tokenize(query);
  if (!tokens.length) return 1;

  let score = 0;
  for (const token of tokens) {
    if (normalize(prompt.title).includes(token)) score += 8;
    if (normalize(prompt.tags?.join(" ")).includes(token)) score += 6;
    if (normalize(prompt.category).includes(token)) score += 5;
    if (normalize(prompt.scenario).includes(token)) score += 4;
    if (haystack.includes(token)) score += 2;
  }

  return score;
}

function filteredPrompts() {
  const query = searchMode === "intent" ? nodes.intentInput.value : nodes.searchInput.value;
  return prompts
    .map((prompt) => ({
      prompt,
      score: scorePrompt(prompt, `${query} ${activeTag}`)
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.prompt.updatedAt - a.prompt.updatedAt)
    .map((item) => item.prompt);
}

function renderTags() {
  const tags = [...new Set(prompts.flatMap((prompt) => [prompt.category, ...(prompt.tags || [])]).filter(Boolean))].slice(0, 16);
  nodes.quickTags.innerHTML = "";

  for (const tag of tags) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tag-chip${activeTag === tag ? " active" : ""}`;
    button.textContent = tag;
    button.addEventListener("click", () => {
      activeTag = activeTag === tag ? "" : tag;
      render();
    });
    nodes.quickTags.append(button);
  }
}

function renderList() {
  const results = filteredPrompts();
  nodes.resultCount.textContent = `${results.length} 条`;
  nodes.promptList.innerHTML = "";

  if (!results.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "没有匹配的提示词。可以换个说法，或者新建一条。";
    nodes.promptList.append(empty);
    return;
  }

  if (!results.some((prompt) => prompt.id === activeId)) {
    activeId = results[0].id;
  }

  for (const prompt of results) {
    const card = nodes.template.content.firstElementChild.cloneNode(true);
    card.classList.toggle("active", prompt.id === activeId);
    card.querySelector(".card-category").textContent = prompt.category || "未分类";
    card.querySelector(".card-title").textContent = prompt.title || "未命名提示词";
    card.querySelector(".card-scenario").textContent = prompt.scenario || "还没有填写适用场景";
    card.querySelector(".card-tags").textContent = (prompt.tags || []).map((tag) => `#${tag}`).join(" ");
    card.addEventListener("click", () => {
      activeId = prompt.id;
      render();
    });
    nodes.promptList.append(card);
  }
}

function renderEditor() {
  const prompt = prompts.find((item) => item.id === activeId);
  nodes.form.classList.toggle("hidden", !prompt);

  if (!prompt) return;

  nodes.title.value = prompt.title || "";
  nodes.category.value = prompt.category || "";
  nodes.tags.value = (prompt.tags || []).join(", ");
  nodes.scenario.value = prompt.scenario || "";
  nodes.content.value = prompt.content || "";
}

function render() {
  renderTags();
  renderList();
  renderEditor();
}

function setStatus(message) {
  nodes.saveState.textContent = message;
}

function persistPrompts({ sync = true } = {}) {
  cachePrompts();
  setStatus(syncState.cloudReady ? "已本地保存，正在同步..." : "已本地保存，未配置云同步");

  if (sync && syncState.cloudReady) {
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncToCloud().catch((error) => {
        setStatus(`同步失败：${error.message}`);
      });
    }, 450);
  }
}

function updateActivePrompt(patch) {
  prompts = prompts.map((prompt) =>
    prompt.id === activeId ? { ...prompt, ...patch, updatedAt: Date.now() } : prompt
  );
  persistPrompts();
  renderTags();
  renderList();
}

function activePrompt() {
  return prompts.find((prompt) => prompt.id === activeId);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.left = "-9999px";
  document.body.append(helper);
  helper.select();
  document.execCommand("copy");
  helper.remove();
}

function bytesToBase64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function sha256Base64Url(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64(hash).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptPayload(data) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(syncState.password, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);

  return JSON.stringify({
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(ciphertext)
  });
}

async function decryptPayload(encryptedPayload) {
  const payload = JSON.parse(encryptedPayload);
  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.data);
  const key = await deriveKey(syncState.password, salt);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext));
}

function supabaseUrl(path) {
  return `${syncState.settings.url.replace(/\/$/, "")}/rest/v1/${path}`;
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: syncState.settings.anonKey,
    Authorization: `Bearer ${syncState.settings.anonKey}`,
    ...extra
  };
}

async function loadFromCloud() {
  if (!syncState.cloudReady) return null;

  const url = supabaseUrl(
    `prompt_libraries?library_id=eq.${encodeURIComponent(syncState.libraryId)}&select=encrypted_payload,updated_at`
  );
  const response = await fetch(url, {
    headers: supabaseHeaders()
  });

  if (!response.ok) {
    throw new Error(`云端读取失败 ${response.status}`);
  }

  const rows = await response.json();
  if (!rows.length) return null;

  try {
    const cloudPrompts = await decryptPayload(rows[0].encrypted_payload);
    if (!Array.isArray(cloudPrompts)) throw new Error("云端数据格式不正确");
    return cloudPrompts;
  } catch {
    throw new Error("密码不正确，无法解密云端数据");
  }
}

async function syncToCloud() {
  if (!syncState.cloudReady || !syncState.unlocked) return;

  const encryptedPayload = await encryptPayload(prompts);
  const response = await fetch(supabaseUrl("prompt_libraries"), {
    method: "POST",
    headers: supabaseHeaders({
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates"
    }),
    body: JSON.stringify({
      library_id: syncState.libraryId,
      encrypted_payload: encryptedPayload,
      updated_at: new Date().toISOString()
    })
  });

  if (!response.ok) {
    throw new Error(`云端写入失败 ${response.status}`);
  }

  setStatus(`已同步 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`);
}

async function unlock(password) {
  syncState.password = password;
  syncState.libraryId = await sha256Base64Url(`chang-prompts:${password}`);
  syncState.cloudReady = hasCloudSettings();
  nodes.unlockState.textContent = syncState.cloudReady ? "正在读取云端加密库..." : "未配置 Supabase，将使用本地加密库。";

  const cachedPrompts = loadCachedPrompts(syncState.libraryId);
  let loadedPrompts = cachedPrompts;

  if (syncState.cloudReady) {
    const cloudPrompts = await loadFromCloud();
    loadedPrompts = cloudPrompts || cachedPrompts;
  }

  prompts = loadedPrompts;
  activeId = prompts[0]?.id ?? null;
  syncState.unlocked = true;
  nodes.lockScreen.classList.add("hidden");
  nodes.password.value = "";
  cachePrompts();
  render();

  if (syncState.cloudReady) {
    await syncToCloud();
  } else {
    setStatus("已解锁，本地保存中");
  }
}

function lockLibrary() {
  syncState.unlocked = false;
  syncState.password = "";
  syncState.libraryId = "";
  prompts = [];
  activeId = null;
  nodes.lockScreen.classList.remove("hidden");
  nodes.unlockState.textContent = "忘记密码将无法恢复已加密的云端数据。";
  nodes.password.focus();
}

function openSettings() {
  nodes.supabaseUrl.value = syncState.settings.url;
  nodes.supabaseKey.value = syncState.settings.anonKey;
  nodes.settingsDialog.showModal();
}

function bindEvents() {
  nodes.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      searchMode = tab.dataset.mode;
      nodes.tabs.forEach((item) => item.classList.toggle("active", item === tab));
      nodes.intentInput.classList.toggle("hidden", searchMode !== "intent");
      nodes.searchInput.placeholder =
        searchMode === "intent" ? "也可以补充关键词进一步缩小范围" : "搜索标题、标签、场景或提示词内容";
      render();
    });
  });

  nodes.unlockForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    nodes.unlockState.textContent = "正在解锁...";
    try {
      await unlock(nodes.password.value);
    } catch (error) {
      nodes.unlockState.textContent = error.message;
    }
  });

  nodes.lockBtn.addEventListener("click", lockLibrary);
  nodes.syncSettingsBtn.addEventListener("click", openSettings);
  nodes.settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveSettings({
      url: nodes.supabaseUrl.value.trim(),
      anonKey: nodes.supabaseKey.value.trim()
    });
    nodes.settingsDialog.close();
    setStatus(syncState.cloudReady ? "同步设置已保存，下一次保存会同步" : "同步设置为空，当前仅本地保存");
  });
  nodes.clearSettingsBtn.addEventListener("click", () => {
    saveSettings({ url: "", anonKey: "" });
    nodes.supabaseUrl.value = "";
    nodes.supabaseKey.value = "";
    setStatus("同步设置已清空");
  });

  nodes.searchInput.addEventListener("input", render);
  nodes.intentInput.addEventListener("input", render);
  nodes.clearSearchBtn.addEventListener("click", () => {
    nodes.searchInput.value = "";
    nodes.intentInput.value = "";
    activeTag = "";
    render();
  });

  nodes.title.addEventListener("input", () => updateActivePrompt({ title: nodes.title.value }));
  nodes.category.addEventListener("input", () => updateActivePrompt({ category: nodes.category.value }));
  nodes.tags.addEventListener("input", () =>
    updateActivePrompt({
      tags: nodes.tags.value
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    })
  );
  nodes.scenario.addEventListener("input", () => updateActivePrompt({ scenario: nodes.scenario.value }));
  nodes.content.addEventListener("input", () => updateActivePrompt({ content: nodes.content.value }));

  nodes.newBtn.addEventListener("click", () => {
    const prompt = {
      id: crypto.randomUUID(),
      title: "新的提示词",
      category: "",
      tags: [],
      scenario: "",
      content: "",
      updatedAt: Date.now()
    };
    prompts = [prompt, ...prompts];
    activeId = prompt.id;
    persistPrompts();
    render();
    nodes.title.focus();
    nodes.title.select();
  });

  nodes.copyBtn.addEventListener("click", async () => {
    const prompt = activePrompt();
    if (!prompt) return;
    try {
      await copyText(prompt.content || "");
      setStatus("已复制到剪贴板");
    } catch {
      setStatus("复制失败，请手动选中内容复制");
    }
  });

  nodes.duplicateBtn.addEventListener("click", () => {
    const prompt = activePrompt();
    if (!prompt) return;
    const copy = {
      ...prompt,
      id: crypto.randomUUID(),
      title: `${prompt.title || "未命名提示词"} 副本`,
      updatedAt: Date.now()
    };
    prompts = [copy, ...prompts];
    activeId = copy.id;
    persistPrompts();
    render();
  });

  nodes.deleteBtn.addEventListener("click", () => {
    if (prompts.length <= 1) {
      updateActivePrompt({ title: "新的提示词", category: "", tags: [], scenario: "", content: "" });
      return;
    }
    prompts = prompts.filter((prompt) => prompt.id !== activeId);
    activeId = prompts[0]?.id ?? null;
    persistPrompts();
    render();
  });

  nodes.exportBtn.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(prompts, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "chang-prompts.json";
    link.click();
    URL.revokeObjectURL(url);
  });

  nodes.importInput.addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    try {
      const text = await file.text();
      const imported = JSON.parse(text);
      if (!Array.isArray(imported)) throw new Error("Invalid prompt library");
      prompts = imported.map((prompt) => ({
        id: prompt.id || crypto.randomUUID(),
        title: prompt.title || "未命名提示词",
        category: prompt.category || "",
        tags: Array.isArray(prompt.tags) ? prompt.tags : [],
        scenario: prompt.scenario || "",
        content: prompt.content || "",
        updatedAt: prompt.updatedAt || Date.now()
      }));
      activeId = prompts[0]?.id ?? null;
      persistPrompts();
      render();
    } catch {
      setStatus("导入失败，请检查 JSON 文件");
    } finally {
      nodes.importInput.value = "";
    }
  });
}

bindEvents();
lockLibrary();
