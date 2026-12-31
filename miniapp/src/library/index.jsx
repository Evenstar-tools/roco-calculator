import { useEffect, useMemo, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import { Button, Input, ScrollView, Text, View } from "@tarojs/components";
import { libraryConnection, closeLibrary } from "../services/library-bridge.js";
import SeasonAssetImage from "../components/SeasonAssetImage.jsx";
import { createSpiritSearchIndex } from "../view-models/spirit-search.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { getNature, QUICK_STATS, STAT_LABELS } from "../shared/domain/natures.js";
import { activateEntry, bundled, differences, exportLibrary, persistLibrary, saveEntry, updateEntries } from "./model.js";
import { battleSeats } from "../state/battle-seats.js";
import { MINIAPP_CONFIG_LIBRARY_KEY } from "../state/config-library.js";
import { MINIAPP_FAVORITES_KEY } from "../state/favorites.js";
import { DamageExport, ExportActions } from "./Export.jsx";
import ImportPane from "./Import.jsx";
import "../styles/tokens.css";
import "./index.css";

function leave() {
  return Taro.navigateBack({ delta: 1 }).catch(() => Taro.reLaunch({ url: "/pages/index/index" }));
}

export default function LibraryPage() {
  const [ctx] = useState(libraryConnection);
  useEffect(() => {
    if (ctx?.mode === "damage") Taro.setNavigationBarTitle?.({ title: "承伤导出" });
    return () => closeLibrary(ctx);
  }, [ctx]);
  return <View className="page lib">
    {!ctx ? <View className="lib-stack"><Text>请从计算器打开配置库</Text>
      <Button className="lib-btn" onClick={leave}>返回计算器</Button></View> :
      ctx.mode === "damage" ? <DamageExport ctx={ctx} leave={leave} /> : <Library ctx={ctx} />}
  </View>;
}

const filters = ["全部", "个人", "常用", "收藏"];
const pageSize = 24;

// 只有成功回执计时。等待写入、失败和重试不会被旧计时器清掉。
function useFeedback() {
  const [value, setValue] = useState(null);
  useEffect(() => {
    if (!value?.done) return;
    const timer = setTimeout(() => setValue(null), 1800);
    return () => clearTimeout(timer);
  }, [value]);
  return [value, setValue];
}

function Directory({ ctx, current, commit, notify, saved, startExport, startImport }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const [expanded, setExpanded] = useState(null);
  const [menu, setMenu] = useState(null);
  const [starStatus, setStarStatus] = useFeedback();
  const [limit, setLimit] = useState(pageSize);
  const { snapshot, store, petImages } = ctx;
  const { configLibrary, favoriteIds } = current;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const search = useMemo(() => new Map(createSpiritSearchIndex(snapshot).items.map(item =>
    [item.spirit.id, { name: item.nameText, text: item.searchText + "|" + (item.spirit.dexNo ?? "") }])), [snapshot]);
  const records = useMemo(() => {
    const configs = new Map(configLibrary.entries.map(item => [item.spiritId, item]));
    const favorites = new Set(favoriteIds);
    // 旧档仍可完整导出，空搜索及收藏筛选和首页共用可见精灵范围。
    return [...new Set([...configs.keys(), ...favorites])].filter(id => search.has(id)).map(id => {
      const entry = configs.get(id);
      return { id, entry, favorite: favorites.has(id),
        group: !entry ? "仅收藏" : bundled(configLibrary, entry) ? "常用" : "个人" };
    });
  }, [configLibrary, favoriteIds, search]);
  const term = query.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const exportingAll = !records.length || (filter === "全部" && !term);
  const hasStored = configLibrary.entries.length || favoriteIds.length;
  const rows = records.filter(row => (filter === "全部" || filter === row.group || (filter === "收藏" && row.favorite)) &&
    (!term || search.get(row.id).text.includes(term)));
  const exact = term && rows.find(row => search.get(row.id).name === term);
  const displayRows = exact && exact !== rows[0] ? [exact, ...rows.filter(row => row !== exact)] : rows;
  const battle = store.getState();
  // 保存卡和代入按钮固定对应真实左右，文案随方向标明出招方与目标。
  const seats = battleSeats(battle);
  const sides = battle.activeDirection === "reverse" ? [seats[1], seats[0]] : seats;
  function toggleEntry(id) {
    setMenu(null);
    setExpanded(open => open === id ? null : id);
  }

  function star(id, favorite) {
    const next = favorite ? favoriteIds.filter(key => key !== id) : [...favoriteIds, id];
    setMenu(null);
    commit({ ...current, favoriteIds: next }, favorite ? "已取消收藏" : "已收藏", {
      star: (text, retry, done) => setStarStatus({ id, text, retry, done }),
    });
  }

  async function save(side) {
    try {
      const entry = saveEntry(snapshot, store.getState().sides[side]);
      const old = configLibrary.entries.find(item => item.spiritId === entry.spiritId);
      const name = spirits[entry.spiritId].fullName;
      if (old) {
        const changes = differences(snapshot, old, entry);
        if (!changes.length && !bundled(configLibrary, old)) { notify({ side, text: "已是最新", done: true }); return; }
        const content = changes.length ? changes.join("\n") : "与常用配置相同，保存为个人配置？";
        const position = side === "attacker" ? "左侧" : "右侧";
        if (!(await Taro.showModal({ title: "用" + position + "覆盖" + name + "配置？", content, confirmText: "覆盖" }))?.confirm) return;
      }
      commit(updateEntries(current, { upsert: [entry] }), "已保存", { side });
    } catch (error) { notify(error.message || "保存失败"); }
  }

  async function remove(id) {
    const name = spirits[id].fullName;
    try {
      const result = await Taro.showModal({ title: "删除配置", content: "删除" + name + "的配点、技能和特性设置？收藏不变。",
        confirmText: "删除", confirmColor: "#bd342b" });
      if (result?.confirm && commit(updateEntries(current, { remove: id }), name + "配置已删除")) {
        setMenu(null); setExpanded(null); setStarStatus(null);
      }
    } catch { notify("未能确认删除，原配置已保留"); }
  }

  async function apply(id, entry, side) {
    try {
      activateEntry(ctx, id, entry, side);
    } catch (error) { notify(error.message); return; }
    try { await leave(); } catch { notify("已代入，请手动返回计算器"); }
  }

  return <>
    <View className="lib-row lib-between lib-toolbar">
      <View className="lib-row">
        {records.length ? <>
          <Text className="lib-name">配置 {records.filter(row => row.entry).length}</Text>
          <Text className="lib-note">· 收藏 {records.filter(row => row.favorite).length}</Text>
        </> : <Text className="lib-name">{hasStored ? "仅有旧档，可导出" : "暂无配置或收藏"}</Text>}
      </View>
      <View className="lib-row">
        <Button className="lib-btn" onClick={startImport}>导入</Button>
        {!!hasStored && <Button className="lib-btn" disabled={!exportingAll && !rows.length}
          onClick={() => startExport(exportingAll ? undefined : rows.map(row => row.id), exportingAll)}>导出</Button>}
      </View>
    </View>
    <View className="lib-row">
      {sides.map(({ side: key, role, position }) => {
        const side = battle.sides[key];
        const spirit = spirits[side.spiritId];
        const src = petImages?.[side.spiritId] ?? spirit?.imageUrl;
        const status = saved?.side === key ? saved : null;
        return spirit && search.has(side.spiritId) && !side.battleForm ? <Button key={key} aria-label={`${status?.retry ? "重试" : ""}保存${position} · ${role}${spirit.fullName}`}
          className="lib-btn lib-save" disabled={!!status && !status.done && !status.retry}
          onClick={status?.retry || (() => save(key))}>
          {src && <SeasonAssetImage className="lib-pet" mode="aspectFit" src={src} aria-hidden="true" />}
          <View className="lib-flex">
            {status ? <Text role="status" className={status.retry ? "lib-note lib-failed" : "lib-note lib-status"}>
              {status.retry ? "保存失败 · 重试" : status.text}
            </Text> : <Text className="lib-note">保存{position} · {role}</Text>}
            <Text className="lib-name">{spirit.fullName}</Text>
          </View>
        </Button> : null;
      })}
    </View>
    {sides.some(({ side }) => battle.sides[side].battleForm) ? <Text className="lib-note">临时形态请切回原形态后保存。</Text> : null}
    {!!records.length && <>
    <View className="lib-row lib-search">
      <View className="lib-lens" aria-hidden="true" />
      <Input className="lib-query" placeholder="精灵名、别名、图鉴号" aria-label="筛选配置" value={query}
        onInput={event => { setQuery(event.detail?.value ?? event.target?.value ?? ""); setLimit(pageSize); }} />
      {query ? <Button className="lib-btn" aria-label="清空筛选" onClick={() => { setQuery(""); setLimit(pageSize); }}>×</Button> : null}
    </View>
    <View className="lib-row lib-tabs">
      {filters.map(item => <Button key={item} aria-pressed={item === filter}
        aria-label={item === filter && rows.length ? item + " " + rows.length + " 只" : item}
        className={"lib-btn" + (item === filter ? " lib-on" : "")}
        onClick={() => { setFilter(item); setLimit(pageSize); }}>
        {item === filter && rows.length ? item + " " + rows.length : item}
      </Button>)}
    </View>
    <ScrollView className="lib-scroll" scrollY key={filter + query}
      onScrollToLower={() => { if (rows.length > limit) setLimit(limit + pageSize); }}>
      {!rows.length && <View className="lib-row lib-between">
        <Text className="lib-note">{term ? "没有匹配的精灵" : "暂无" + filter + (filter === "收藏" ? "" : "配置")}</Text>
        {filter !== "全部" && <Button className="lib-btn" onClick={() => {
          setQuery(""); setFilter("全部"); setLimit(pageSize);
        }}>查看全部</Button>}
      </View>}
      {displayRows.slice(0, limit).map(({ id, entry, group, favorite }) => {
        const spirit = spirits[id];
        const name = spirit.fullName;
        const open = expanded === id;
        const feedback = starStatus?.id === id ? starStatus : null;
        const src = petImages?.[id] ?? spirit.imageUrl;
        return <View key={id} className="lib-card lib-item">
          <View className="lib-row lib-item-heading">
            <Button className="lib-btn lib-summary" aria-label={"查看" + name + "配置"} aria-expanded={open}
              onClick={() => toggleEntry(id)}>
              {src ? <SeasonAssetImage className="lib-pet" mode="aspectFit" src={src} aria-hidden="true" /> : null}
              <View className="lib-flex">
                <Text className="lib-name">{name}</Text>
                <View className={feedback ? "lib-meta lib-meta--status" : "lib-meta"}>
                  <Text className="lib-note lib-type">{group}{entry ? " · " + getNature(entry.natureId).name : ""}</Text>
                  {feedback && <Text role="status" className={feedback.retry ? "lib-note lib-status lib-failed" : "lib-note lib-status"}>{feedback.text}</Text>}
                </View>
              </View>
            </Button>
            {feedback?.retry ? <Button className="lib-btn lib-more" onClick={feedback.retry}>重试</Button> :
              entry && <Button className="lib-btn lib-more" aria-expanded={menu === id}
                aria-label={name + "配置操作"} onClick={() => setMenu(menu === id ? null : id)}>•••</Button>}
            <Button className="lib-btn lib-expand" aria-label={(open ? "收起" : "展开") + name + "详情"}
              aria-expanded={open} onClick={() => toggleEntry(id)}>
              <View aria-hidden="true" className={open ? "lib-caret lib-up" : "lib-caret"} />
            </Button>
            <Button className={"lib-btn lib-star" + (favorite ? " lib-on" : "")} aria-label={(favorite ? "取消收藏" : "收藏") + name}
              aria-pressed={favorite} onClick={() => star(id, favorite)}>{favorite ? "★" : "☆"}</Button>
          </View>
          {menu === id && entry && <View className="lib-row lib-divider">
            <Button className="lib-btn" onClick={() => setMenu(null)}>取消</Button>
            <Button className="lib-btn lib-danger" onClick={() => remove(id)}>删除配置</Button>
          </View>}
          {open ? <View className="lib-stack lib-divider">
            {entry ? <>
              <Text className="lib-skills" aria-label={battle.mode === "single" ? "单技能模式使用首个已配技能" : "技能"}>
                {entry.skills.map(slot => skills[slot]?.name ?? "空").join(" / ")}
              </Text>
              <Text className="lib-note">个体值</Text>
              <View className="lib-stats">{QUICK_STATS.map(key =>
                <View className="lib-stat" key={key}><Text className="lib-note">{STAT_LABELS[key]}</Text><Text className="lib-stat-value">{entry.displayIvs[key]}</Text></View>
              )}</View>
            </> : <Text className="lib-note">仅收藏，代入时使用默认配置。</Text>}
            <View className="lib-row">
              {sides.map(({ side, position, role }) => <Button className="lib-btn lib-on lib-flex" key={side}
                onClick={() => apply(id, entry, side)}>代入{position} · {role}</Button>)}
            </View>
          </View> : null}
        </View>;
      })}
      {rows.length > limit ? <Button className="lib-btn" onClick={() => setLimit(limit + pageSize)}>更多配置</Button> : null}
    </ScrollView>
    </>}
  </>;
}

function Library({ ctx }) {
  const [current, setCurrent] = useState(() => ({ configLibrary: ctx.configLibrary, favoriteIds: ctx.favoriteIds }));
  const [pane, setPane] = useState(null);
  const [message, setMessage] = useFeedback();
  const revision = useRef({ star: 0, data: 0 });
  function show(next) { setPane(next); setMessage(""); }
  function commit(next, notice, { star, side } = {}) {
    const channel = star ? "star" : "data";
    const ticket = ++revision.current[channel];
    const report = star || ((text, retry, done) => setMessage({ side, text, retry, done }));
    let value;
    try { value = persistLibrary(ctx, current, next); }
    catch (error) {
      if (star) report("保存失败", () => commit(next, notice, { star }));
      else setMessage(error.message || "配置更新失败");
      return false;
    }
    setCurrent(value);
    setPane(null);
    async function check(retry = false) {
      if (!Taro.confirmStorageSave) return report(notice, null, true);
      report("保存中…");
      const keys = star ? [MINIAPP_FAVORITES_KEY] : [MINIAPP_CONFIG_LIBRARY_KEY];
      if (!star && String(current.favoriteIds) !== String(value.favoriteIds)) keys.push(MINIAPP_FAVORITES_KEY);
      let ok;
      try { ok = await Taro.confirmStorageSave(keys, retry); }
      catch { ok = false; }
      if (ticket === revision.current[channel]) {
        if (ok) report(notice, null, true);
        else report("保存失败", () => check(true));
      }
    }
    check();
    try { ctx.onLibraryChange(value); }
    catch { setMessage("配置库已更新，请重新打开计算器刷新"); }
    return true;
  }
  function startExport(selected, all) {
    try {
      const text = exportLibrary(ctx.snapshot, current, selected);
      const { entryCount, favoriteSpiritIds } = JSON.parse(text);
      show({ label: all ? "导出全部" : "导出当前筛选", text, entryCount, favoriteCount: favoriteSpiritIds.length });
    } catch (error) { setMessage(error.message); }
  }
  return <View className="lib-layout">
    {message && !message.side ? <View className={"lib-message lib-row " + (message.done ? "lib-flash" : "lib-between")} role="status">
      <Text>{message.text || message}</Text>
      {message.retry && <Button className="lib-btn" onClick={message.retry}>重试</Button>}
    </View> : null}
    <View className="lib-layout lib-directory" style={{ display: pane ? "none" : "flex" }}>
      <Directory key={current.configLibrary.entries.length || current.favoriteIds.length ? "records" : "empty"} ctx={ctx} current={current} commit={commit} notify={setMessage} saved={message}
        startImport={() => show({ label: "导入配置" })} startExport={startExport} />
    </View>
    {pane ? <>
      <View className="lib-row lib-between">
        <Text className="lib-title">{pane.label}</Text>
        <Button className="lib-btn" onClick={() => show(null)}>返回配置库</Button>
      </View>
      <ScrollView className="lib-scroll" scrollY>
        {pane.text ? <View className="lib-card lib-stack">
          <Text className="lib-name">{pane.entryCount} 条配置 · {pane.favoriteCount} 个收藏</Text>
          <Text className="lib-note">国服 Web 和小程序通用 · 含性格、个体、技能槽和特性</Text>
          <ExportActions name={"洛克配置库-" + Date.now()} text={pane.text} />
        </View> : <ImportPane current={current} snapshot={ctx.snapshot} commit={commit} />}
      </ScrollView>
    </> : null}
  </View>;
}
