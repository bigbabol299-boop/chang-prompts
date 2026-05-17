# CHANG

CHANG 是一个提示词笔记网页，支持搜索、按需求检索、复制提示词、导入导出，以及基于共享密码的 Supabase 加密同步。

## 本地使用

直接打开 `index.html`。首次进入需要输入共享密码；如果没有配置 Supabase，数据会保存在当前浏览器本地。

## Supabase 同步

1. 在 Supabase 创建项目。
2. 打开 SQL Editor，执行 `supabase.sql`。
3. 在网页右上角点“同步设置”，填写：
   - Supabase URL，例如 `https://xxxx.supabase.co`
   - Project API keys 里的 `anon public` key
4. 输入同一个共享密码的设备会打开同一个加密提示词库。

提示词内容会在浏览器中加密后再上传。忘记共享密码后，云端数据无法恢复。

## GitHub Pages

将 `index.html`、`styles.css`、`app.js`、`README.md`、`supabase.sql` 推送到 `chang-prompts` 仓库的 `main` 分支，然后在仓库 Settings -> Pages 里选择：

- Source: Deploy from a branch
- Branch: `main`
- Folder: `/ (root)`

发布后访问地址通常是：

`https://<你的 GitHub 用户名>.github.io/chang-prompts/`
