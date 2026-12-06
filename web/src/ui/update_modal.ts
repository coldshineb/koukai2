// ui/update_modal.ts — Nightly 版本检查、提交日志展示与下载跳转弹窗
import { formatBuildTimestamp, getBuildBadgeLabel, getBuildInfo } from "../core/build_info.ts";
import { createDefaultPrefs, savePrefs, type UserPrefs } from "../core/prefs.ts";
import {
  checkNightlyUpdate,
  getCachedUpdateResult,
  notifyUpdateStateChanged,
  openExternalUrl,
  type UpdateCheckResult,
} from "../core/updater.ts";
import { createDomModal } from "./modal_base.ts";

function statusMeta(res: UpdateCheckResult | null, loading: boolean): { badge: string; cls: string; title: string } {
  if (loading) {
    return { badge: "检查中", cls: "checking", title: "正在查询最新 Nightly 版本与提交日志…" };
  }
  if (!res || !res.ok) {
    return {
      badge: "检查失败",
      cls: "error",
      title: res?.errorMessage || "无法获取更新信息，请检查网络连接后重试。",
    };
  }
  if (res.status === "update-available" && res.latest) {
    const cnt = res.newCommits.length;
    return {
      badge: cnt > 0 ? `有 ${cnt} 条新提交` : "发现新版本",
      cls: "available",
      title: `最新 Nightly (${res.latest.shortSha}) 已发布，可下载更新。`,
    };
  }
  if (res.status === "dev-ahead") {
    return {
      badge: "本地构建",
      cls: "dev",
      title: "当前为本地开发构建，下方列出远端最新 Nightly 的近期提交。",
    };
  }
  return {
    badge: "已是最新",
    cls: "latest",
    title: "当前已是最新 Nightly 构建。",
  };
}

export function openDomUpdateModal(ctx?: { prefs?: UserPrefs } | null): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    let loading = true;
    let curRes: UpdateCheckResult | null = getCachedUpdateResult();
    const prefs = ctx?.prefs ?? createDefaultPrefs();

    const finish = () => {
      if (settled) return;
      settled = true;
      h.close();
      resolve();
    };

    const h = createDomModal({
      title: "Nightly 更新与提交日志",
      size: "wide",
      cancelable: true,
      closeLabel: "关闭",
      onCancel: finish,
    });
    h.modal.classList.add("uw2-update-modal");

    const pane = document.createElement("div");
    pane.className = "uw2-pane uw2-update-pane";
    h.body.appendChild(pane);

    const footer = document.createElement("div");
    footer.className = "uw2-modal-footer";
    const repoNote = document.createElement("span");
    repoNote.className = "uw2-update-repo";
    repoNote.textContent = `仓库 ${getBuildInfo().repo} · Tag: ${getBuildInfo().releaseTag}`;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "uw2-btn";
    closeBtn.textContent = "关闭";
    closeBtn.addEventListener("click", finish);
    footer.append(repoNote, closeBtn);
    h.modal.appendChild(footer);

    const render = () => {
      if (settled) return;
      pane.innerHTML = "";

      const info = curRes?.current ?? getBuildInfo();
      const meta = statusMeta(curRes, loading);

      const summary = document.createElement("div");
      summary.className = "uw2-action-box";

      const head = document.createElement("div");
      head.className = "uw2-update-head";
      const badge = document.createElement("span");
      badge.className = `uw2-update-badge ${meta.cls}`;
      badge.textContent = meta.badge;
      const headMsg = document.createElement("span");
      headMsg.className = "uw2-update-headline";
      headMsg.textContent = meta.title;
      head.append(badge, headMsg);
      summary.appendChild(head);

      const verGrid = document.createElement("div");
      verGrid.className = "uw2-update-ver-grid";

      const curCard = document.createElement("div");
      curCard.className = "uw2-update-ver-card";
      curCard.innerHTML =
        `<div class="uw2-update-ver-k">当前版本</div>` +
        `<div class="uw2-update-ver-v">${getBuildBadgeLabel(info)}</div>` +
        `<div class="uw2-update-ver-sub">构建时间：${formatBuildTimestamp(info.builtAt)}</div>`;

      const latCard = document.createElement("div");
      latCard.className = "uw2-update-ver-card";
      if (curRes?.latest) {
        latCard.innerHTML =
          `<div class="uw2-update-ver-k">最新 Nightly</div>` +
          `<div class="uw2-update-ver-v">Nightly · ${curRes.latest.shortSha}</div>` +
          `<div class="uw2-update-ver-sub">发布时间：${formatBuildTimestamp(curRes.latest.builtAt)}</div>`;
      } else {
        latCard.innerHTML =
          `<div class="uw2-update-ver-k">最新 Nightly</div>` +
          `<div class="uw2-update-ver-v">${loading ? "读取中…" : "暂未获取到"}</div>` +
          `<div class="uw2-update-ver-sub">点击下方按钮重新拉取清单</div>`;
      }
      verGrid.append(curCard, latCard);
      summary.appendChild(verGrid);

      const actRow = document.createElement("div");
      actRow.className = "uw2-update-actions";

      const recheckBtn = document.createElement("button");
      recheckBtn.type = "button";
      recheckBtn.className = "uw2-btn";
      recheckBtn.disabled = loading;
      recheckBtn.textContent = loading ? "检查中…" : "重新检查";
      recheckBtn.addEventListener("click", () => { void runCheck(true); });
      actRow.appendChild(recheckBtn);

      if (curRes?.ok && curRes.recommendedAssetUrl) {
        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = curRes.status === "update-available" ? "uw2-btn uw2-btn-primary" : "uw2-btn";
        dlBtn.textContent = `下载新版 (${curRes.recommendedAssetLabel})`;
        dlBtn.addEventListener("click", () => { void openExternalUrl(curRes!.recommendedAssetUrl); });
        actRow.appendChild(dlBtn);
      }

      const relUrl = curRes?.compareUrl || curRes?.latest?.releaseUrl || `https://github.com/${info.repo}/releases/tag/${info.releaseTag}`;
      const cmpBtn = document.createElement("button");
      cmpBtn.type = "button";
      cmpBtn.className = "uw2-btn";
      cmpBtn.textContent = curRes?.status === "update-available" ? "查看 GitHub 对比" : "打开发布页";
      cmpBtn.addEventListener("click", () => { void openExternalUrl(relUrl); });
      actRow.appendChild(cmpBtn);

      if (
        curRes?.ok
        && curRes.status === "update-available"
        && curRes.latest?.sha
        && ctx?.prefs
        && prefs.ignoredNightlySha !== curRes.latest.sha
      ) {
        const ignoreBtn = document.createElement("button");
        ignoreBtn.type = "button";
        ignoreBtn.className = "uw2-btn";
        ignoreBtn.textContent = "忽略此版本";
        ignoreBtn.addEventListener("click", () => {
          prefs.ignoredNightlySha = curRes!.latest!.sha;
          savePrefs(prefs);
          notifyUpdateStateChanged();
          render();
        });
        actRow.appendChild(ignoreBtn);
      }

      summary.appendChild(actRow);
      pane.appendChild(summary);

      const commits = curRes?.allCommits ?? [];
      const newCount = curRes?.newCommits.length ?? 0;
      const listTitle = document.createElement("div");
      listTitle.className = "uw2-pane-title";
      listTitle.textContent = curRes?.ok
        ? (newCount > 0 ? `提交日志（含 ${newCount} 条未更新提交 · 共 ${commits.length} 条）` : `近期提交日志（${commits.length} 条）`)
        : "提交日志";
      pane.appendChild(listTitle);

      const list = document.createElement("div");
      list.className = "uw2-list-col uw2-update-commits";
      if (loading && !commits.length) {
        const empty = document.createElement("div");
        empty.className = "uw2-update-empty";
        empty.textContent = "正在拉取 Nightly 提交记录…";
        list.appendChild(empty);
      } else if (!commits.length) {
        const empty = document.createElement("div");
        empty.className = "uw2-update-empty";
        empty.textContent = curRes?.ok ? "暂无提交记录。" : "获取失败，可点击「打开发布页」直接在浏览器查看。";
        list.appendChild(empty);
      } else {
        for (const c of commits) {
          const row = document.createElement("div");
          row.className = `uw2-update-commit ${c.isNew ? "is-new" : ""}`;

          const top = document.createElement("div");
          top.className = "uw2-update-commit-top";
          if (c.isNew) {
            const newTag = document.createElement("span");
            newTag.className = "uw2-update-new-tag";
            newTag.textContent = "NEW";
            top.appendChild(newTag);
          }
          const shaEl = document.createElement("span");
          shaEl.className = "uw2-update-sha";
          shaEl.textContent = c.short;
          const subjEl = document.createElement("span");
          subjEl.className = "uw2-update-subj";
          subjEl.textContent = c.subject || "(无提交说明)";
          top.append(shaEl, subjEl);

          const metaRow = document.createElement("div");
          metaRow.className = "uw2-update-commit-meta";
          const authorTxt = c.author ? `${c.author} · ` : "";
          metaRow.textContent = `${authorTxt}${formatBuildTimestamp(c.date)}`;

          row.append(top, metaRow);
          list.appendChild(row);
        }
      }
      pane.appendChild(list);
    };

    const runCheck = async (force: boolean) => {
      loading = true;
      render();
      try {
        curRes = await checkNightlyUpdate({ force });
      } finally {
        loading = false;
        render();
      }
    };

    void runCheck(false);
  });
}
