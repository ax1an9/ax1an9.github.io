# 写博客指南

## 1. 新建一篇文章

### 方式 A：用 Hexo 命令（推荐）

```bash
npx hexo new "文章标题"
```

这条命令会在 `source/_posts/` 下生成一个 Markdown 文件，并自动填入模板（标题、日期）。

### 方式 B：手动创建

直接在 `source/_posts/` 下新建 `.md` 文件，文件头格式：

```markdown
---
title: 文章标题
date: 2026-06-20
tags:
  - tag1
  - tag2
categories:
  - 分类名
---

这里是正文，用 Markdown 写。
```

---

## 2. 写完怎么发布

```bash
git add -A
git commit -m "post: 文章标题"
git push
```

推送到 GitHub 后，Actions 会自动构建并部署。等 1-2 分钟，访问 https://ax1an9.github.io 就能看到更新。

---

## 3. 目录结构说明

```
source/
├── _posts/          ← 所有文章放这里（Markdown 文件）
├── images/          ← 图片等资源文件（可选）
└── about/           ← 独立页面（如 about/index.md）
```

**注意：**
- 文章文件全部平铺在 `_posts/` 下即可，不需要按分类建子目录
- 分类和标签在文件头的 `categories` / `tags` 字段里定义，Hexo 会自动归类
- 图片放到 `source/images/`，引用时用 `/images/xxx.png`

---

## 4. 常用操作速查

| 操作 | 命令 |
|------|------|
| 新建文章 | `npx hexo new "标题"` |
| 新建草稿 | `npx hexo new draft "标题"` |
| 本地预览 | `npx hexo server` → 访问 http://localhost:4000 |
| 生成静态文件 | `npx hexo generate` |
| 部署推送 | `git add -A && git commit -m "..." && git push` |

---

## 5. 注意事项

- `node_modules/`、`public/`、`db.json` 已经被 `.gitignore` 忽略，不会被提交
- 永远不需要手动运行 `hexo deploy`，GitHub Actions 会自动处理
- 新文章先 `hexo server` 在本地看一下效果，确认无误再 `git push`
