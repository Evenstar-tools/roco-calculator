import { useEffect, useMemo, useState } from "react";
import Taro from "@tarojs/taro";
import { Button, Input, ScrollView, Text, View } from "@tarojs/components";
import { libraryConnection, closeLibrary } from "../services/library-bridge.js";
import SeasonAssetImage from "../components/SeasonAssetImage.jsx";
import { createSpiritSearchIndex } from "../view-models/spirit-search.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { getNature, QUICK_STATS, STAT_LABELS } from "../shared/domain/natures.js";
import { activateEntry, bundled, differences, exportLibrary, persistLibrary, saveEntry, updateEntries } from "./model.js";
import { qdmp } from "./files.js";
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

const sides = [["attacker", "攻击方"], ["defender", "防守方"]];
const filters = ["全部", "个人", "常用", "收藏"];
const pageSize = 24;

function Directory({ ctx, current, commit, notify, startExport, startImport }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(pageSize);
  const { snapshot, store, petImages } = ctx;
  const { configLibrary, favoriteIds } = current;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const search = useMemo(() => new Map(createSpiritSearchIndex(snapshot).items.map(item =>
    [item.spirit.id, item.searchText + "|" + (item.spirit.dexNo ?? "")])), [snapshot]);
  const records = useMemo(() => {
    const configs = new Map(configLibrary.entries.map(item => [item.spiritId, item]));
    const favorites = new Set(favoriteIds);
    return [...new Set([...configs.keys(), ...favorites])].map(id => {
      const entry = configs.get(id);
      return { id, entry, favorite: favorites.has(id),
        group: !entry ? "仅收藏" : bundled(configLibrary, entry) ? "常用" : "个人" };
    });
  }, [configLibrary, favoriteIds]);
  const term = query.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const rows = records.filter(row => (filter === "全部" || filter === row.group || (filter === "收藏" && row.favorite)) &&
    (!term || search.get(row.id)?.includes(term)));
  const battle = store.getState();

  async function save(side) {
    try {
      const entry = saveEntry(snapshot, store.getState().sides[side]);
      const old = configLibrary.entries.find(item => item.spiritId === entry.spiritId);
      const name = spirits[entry.spiritId].fullName;
      if (old) {
        const changes = differences(snapshot, old, entry);
        if (!changes.length && !bundled(configLibrary, old)) { notify(name + " 与本机配置相同"); return; }
        const content = changes.length ? changes.join("\n") : "与常用配置相同，保存为个人配置？";
        if (!(await Taro.showModal({ title: "更新" + name + "配置", content, confirmText: "保存" }))?.confirm) return;
      }
      commit(updateEntries(current, { upsert: [entry] }), name + " · 已更新个人配置");
    } catch (error) { notify(error.message || "保存失败"); }
  }

  async function remove(id) {
    const name = spirits[id].fullName;
    try {
      const result = await Taro.showModal({ title: "删除配置", content: "删除" + name + "的配点、技能和特性设置？收藏不变。",
        confirmText: "删除", confirmColor: "#bd342b" });
      if (result?.confirm && commit(updateEntries(current, { remove: id }), name + "配置已删除")) setExpanded(null);
    } catch { notify("未能确认删除，原配置已保留"); }
  }

  async function apply(id, entry, side) {
    try {
      activateEntry(ctx, id, entry, side);
    } catch (error) { notify(error.message); return; }
    try { await leave(); } catch { notify("已代入，请手动返回计算器"); }
  }

  return <>
    <View className="lib-row lib-between">
      <View className="lib-row">
        {records.length ? <>
          <Text className="lib-name">{configLibrary.entries.length} 条配置</Text>
          <Text className="lib-note">{favoriteIds.length} 个收藏</Text>
        </> : <Text className="lib-name">暂无配置或收藏</Text>}
      </View>
      <View className="lib-row">
        <Button className="lib-btn" onClick={startImport}>导入</Button>
        {!!records.length && <Button className="lib-btn" disabled={!rows.length} onClick={() => startExport(rows.map(row => row.id), filter === "全部" && !term)}>导出</Button>}
      </View>
    </View>
    <View className="lib-row">
      {sides.map(([key, label]) => {
        const side = battle.sides[key];
        const spirit = spirits[side.spiritId];
        return spirit && !side.battleForm ? <Button key={key} aria-label={"保存" + label + spirit.fullName}
          className="lib-btn lib-save" onClick={() => save(key)}>
          <Text className="lib-note">保存{label}</Text><Text>{spirit.fullName}</Text>
        </Button> : null;
      })}
    </View>
    {battle.mode === "single" ? <Text className="lib-note">单技能模式使用首个已配技能</Text> : null}
    {sides.some(([key]) => battle.sides[key].battleForm) ? <Text className="lib-note">临时形态请切回原形态后保存。</Text> : null}
    {!!records.length && <>
    <View className="lib-row">
      <Input className="lib-query" placeholder="精灵名、别名或图鉴号" aria-label="筛选配置" value={query}
        onInput={event => { setQuery(event.detail?.value ?? event.target?.value ?? ""); setLimit(pageSize); }} />
      {query ? <Button className="lib-btn" onClick={() => { setQuery(""); setLimit(pageSize); }}>清空</Button> : null}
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
      {rows.slice(0, limit).map(({ id, entry, group, favorite }) => {
        const spirit = spirits[id];
        const name = spirit.fullName;
        const open = expanded === id;
        const src = petImages?.[id] ?? spirit.imageUrl;
        return <View key={id} className="lib-card lib-item">
          <View className="lib-row">
            <Button className="lib-btn lib-summary" aria-label={"查看" + name + "配置"} aria-expanded={open}
              onClick={() => setExpanded(open ? null : id)}>
              {src ? <SeasonAssetImage className="lib-pet" mode="aspectFit" src={src} aria-hidden="true" /> : null}
              <View className="lib-flex">
                <Text className="lib-name">{name}</Text>
                <Text className="lib-note">{group}{entry ? " · " + getNature(entry.natureId).name : ""}</Text>
              </View>
              <Text className="lib-note">{open ? "收起" : "展开"}</Text>
            </Button>
            <Button className={"lib-btn lib-star" + (favorite ? " lib-on" : "")} aria-label={(favorite ? "取消收藏" : "收藏") + name}
              aria-pressed={favorite} onClick={() => commit(updateEntries(current, {
                favoriteIds: favorite ? favoriteIds.filter(key => key !== id) : [...favoriteIds, id],
              }), name + (favorite ? "已取消收藏" : "已收藏"))}>{favorite ? "★" : "☆"}</Button>
          </View>
          {open ? <View className="lib-stack lib-divider">
            {entry ? <>
              <Text>{entry.skills.map(slot => skills[slot]?.name ?? "空").join(" / ")}</Text>
              <View className="lib-stats">{QUICK_STATS.map(key =>
                <View className="lib-stat" key={key}><Text className="lib-note">{STAT_LABELS[key]}</Text><Text className="lib-stat-value">{entry.displayIvs[key]}</Text></View>
              )}</View>
            </> : <Text className="lib-note">仅收藏，代入时使用默认配置。</Text>}
            <View className="lib-row">
              {sides.map(([key, label]) => <Button className="lib-btn lib-on" key={key} onClick={() => apply(id, entry, key)}>代入{label}</Button>)}
              {entry ? <Button className="lib-btn lib-danger" onClick={() => remove(id)}>删除</Button> : null}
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
  const [message, setMessage] = useState("");
  function show(next) { setPane(next); setMessage(""); }
  function commit(next, notice) {
    let value;
    try { value = persistLibrary(ctx, current, next); }
    catch (error) { setMessage(error.message || "配置更新失败"); return false; }
    setCurrent(value);
    setPane(null);
    setMessage(notice + (qdmp ? " · 后台保存" : ""));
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
    {message ? <Text className="lib-message" role="status">{message}</Text> : null}
    <View className="lib-layout" style={{ display: pane ? "none" : "flex" }}>
      <Directory key={current.configLibrary.entries.length || current.favoriteIds.length ? "records" : "empty"} ctx={ctx} current={current} commit={commit} notify={setMessage}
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
