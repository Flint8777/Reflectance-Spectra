import PlotlyDefault from 'plotly.js-dist-min';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import createPlotlyComponentDefault from 'react-plotly.js/factory';
import {
    BulkUnitDialog,
    ConfirmDialog,
    ExportDialog,
    HeaderSelectDialog,
    InitialPresetDialog,
    LabelSettingDialog,
    NormalizationDialog,
    NoticeBanner,
    UpdateDialog,
} from './components/dialogs.jsx';
import {
    AddFileIcon,
    ArrowDownIcon,
    ArrowUpIcon,
    AutoFitYIcon,
    CalculateIcon,
    CustomOrderIcon,
    ExportIcon,
    ExtIcon,
    IconButton,
    LabelIcon,
    NameIcon,
    NormalizeIcon,
    ReferenceIcon,
    StackIcon,
    TableIcon,
    UnloadIcon,
    UpdateIcon,
    ZoomResetIcon,
} from './components/icons.jsx';
import { MeasurePanel } from './components/MeasurePanel.jsx';
import {
    CalculatePanel,
    EditableName,
    GroupRename,
    ReferencePanel,
    StackPanel,
} from './components/panels.jsx';
import { PRESET_LABELS, palette } from './constants.js';
import { useEntryField } from './hooks/useEntryField.js';
import { useUpdater } from './hooks/useUpdater.js';
import {
    combine,
    displayScale,
    meanAndSpread,
    spreadLines,
} from './lib/derive.js';
import { isOpusExtension, loadFile } from './lib/fileLoaders.js';
import { groupLegendFiles } from './lib/legendOrder.js';
import {
    findYatX,
    normalizeAtX,
    normalizeByMaxInRange,
    scaleToUnitInRange,
    scaleToUnitInView,
} from './lib/normalization.js';
import {
    buildExportFigure,
    minorDtick,
    pickLegendPlacement,
} from './lib/plotLayout.js';

// Vite v8 (Rolldown) が CJS の `__esModule: true` を unwrap せず default 経由で
// `{ default: fn }` を返すため、`.default` フォールバックで実体を取り出す。
// react-plotly.js を factory pattern で使い、軽量な dist-min を Plotly として渡す。
const createPlotlyComponent =
    createPlotlyComponentDefault?.default ?? createPlotlyComponentDefault;
const Plotly = PlotlyDefault?.default ?? PlotlyDefault;
const Plot = createPlotlyComponent(Plotly);

// entry のトレース線色だけを差し替えた新しい entry を返す
const withTraceColor = (entry, color) => ({
    ...entry,
    trace: { ...entry.trace, line: { ...entry.trace.line, color } },
});

// 軸の題の末尾の括弧から単位を取り出す（"Wavelength (μm)" → "μm"）
const unitOf = (label) => {
    // 括弧の中に「(」を許すと、「(」の連続で 2 乗の時間かかる
    const m = String(label || '').match(/\(([^()]+)\)\s*$/);
    return m ? ` ${m[1]}` : '';
};

// 比と差は元のスペクトルと縦軸の意味が違うので、専用のグループに入れて名前と基準線を付ける
const QUANTITIES = {
    ratio: {
        group: 'Ratio',
        sign: '/',
        baseline: 1,
        label: () => 'Ratio',
    },
    difference: {
        group: 'Difference',
        sign: '−',
        baseline: 0,
        label: (yLabel) => `Difference in ${yLabel}`,
    },
};

const notNormalizedMessage = (names, wavelength) =>
    names.length === 1
        ? `1 spectrum was not normalized because x = ${wavelength} is outside its data range: ${names[0]}`
        : `${names.length} spectra were not normalized because x = ${wavelength} is outside their data range: ${names.join(', ')}`;

export default function App() {
    // トレースと、それに対応するファイル名・表示・所属グループを 1 要素にまとめて持つ。
    // 以前は 4 本の並列配列を別々に更新していたので、更新漏れで長さや順序がずれる恐れがあった。
    // 読み出し側は従来どおり並列配列で扱えるよう、フィールドごとの配列を派生させる。
    const [entries, setEntries] = useState([]);
    const traces = useEntryField(entries, 'trace');
    const filesInfo = useEntryField(entries, 'file');
    const visibility = useEntryField(entries, 'visible');
    const traceGroupIds = useEntryField(entries, 'groupId');
    // 簡易グループ機能: グループ配列と各トレースの所属(groupId)、現在表示グループ
    const [groups, setGroups] = useState([
        { id: '1', name: '1' },
        { id: '2', name: '2' },
    ]);
    const [activeGroupId, setActiveGroupId] = useState('1');
    const [groupContextMenu, setGroupContextMenu] = useState({
        visible: false,
        x: 0,
        y: 0,
        groupId: null,
    });
    const [xRange, setXRange] = useState(null);
    const [yRange, setYRange] = useState(null);
    const [cross, setCross] = useState({ x: null, y: null });
    const [relabMeta, setRelabMeta] = useState({});
    const plotRef = useRef(null);
    // react-plotly.js v4 は ref にグラフ div を直接渡す（v2 は instance.el にDOMを持つ）。両対応で取り出す。
    const getPlotEl = useCallback(
        () => plotRef.current?.el ?? plotRef.current,
        [],
    );
    const animFrame = useRef(0);
    // 次のカラーインデックスをトラックし、複数回の追加でも重複しないようにする
    // グループごとの独立カラーカウンタ: { [groupId]: nextPaletteIdx }
    // グループが空になったら該当キーを削除して次回 0 から再スタート
    const groupColorCountersRef = useRef({});

    const [xLabel, setXLabel] = useState('Wavelength (μm)');
    const [yLabel, setYLabel] = useState('Reflectance');
    const [headerCandidates, setHeaderCandidates] = useState([]);
    const [showHeaderDialog, setShowHeaderDialog] = useState(false);
    // これまでにユーザーが選択 / 却下したヘッダー組（再問合せ抑制）
    const [seenHeaders, setSeenHeaders] = useState([]);
    const [showLabelDialog, setShowLabelDialog] = useState(false);
    const [presetSelected, setPresetSelected] = useState(null);
    const [showPresetDialog, setShowPresetDialog] = useState(true);
    const [lockedLabels, setLockedLabels] = useState(false);
    const [unitQueryFiles, setUnitQueryFiles] = useState([]);
    const [unitDialogVisible, setUnitDialogVisible] = useState(false);
    const [unitSelections, setUnitSelections] = useState([]); // 'nm' or 'um' per file
    const [immediateReflectanceFiles, setImmediateReflectanceFiles] = useState(
        [],
    );
    const [xMinInput, setXMinInput] = useState('');
    const [xMaxInput, setXMaxInput] = useState('');
    const [yMinInput, setYMinInput] = useState('');
    const [yMaxInput, setYMaxInput] = useState('');
    const [isDraggingFiles, setIsDraggingFiles] = useState(false);
    // Plotly 自身のズーム状態: onRelayout が発火しないケースも捕捉するため、直接監視する
    const [plotIsZoomed, setPlotIsZoomed] = useState(false);
    const [legendSortKey, setLegendSortKey] = useState('filename'); // 'filename' | 'ext' | 'custom'
    const [legendSortOrder, setLegendSortOrder] = useState('asc'); // 'asc' | 'desc'
    // 同一ファイル内の複数スペクトル群を凡例で展開するかどうか (ファイル名キー集合)
    const [expandedFiles, setExpandedFiles] = useState(() => new Set());
    const [dragOverLegend, setDragOverLegend] = useState(null); // { idx, position: 'before'|'after' } | null

    // 規格化関連: 'none' | 'wavelength' | 'max'
    const [normalizationMode, setNormalizationMode] = useState('none');
    const [normalizationWavelength, setNormalizationWavelength] = useState(2.0);
    // 最大値規格化の参照範囲: 'view'（表示範囲内）| 'all'（全範囲）
    const [normalizationMaxScope, setNormalizationMaxScope] = useState('view');
    const [showNormalizationDialog, setShowNormalizationDialog] =
        useState(false);

    // 確認ダイアログ（波数の換算 / Unload All / Close Group 共通）。
    // 答える前に次の確認が来ても前の分を捨てないよう、順番待ちにして先頭だけを出す
    const [confirmQueue, setConfirmQueue] = useState([]);
    const confirmState = confirmQueue[0] ?? null;
    const requestConfirm = useCallback(
        (request) => setConfirmQueue((prev) => [...prev, request]),
        [],
    );
    const closeConfirm = () => setConfirmQueue((prev) => prev.slice(1));

    // 通知バナー: { type: 'warning'|'error'|'info', message: string, id: number } | null
    const [notice, setNotice] = useState(null);

    // スタック表示関連: 各スペクトルを単位高さにスケールして縦にオフセットする
    const [stackEnabled, setStackEnabled] = useState(false);
    const [stackGap, setStackGap] = useState(0);
    const [showExportDialog, setShowExportDialog] = useState(false);
    const [showMeasure, setShowMeasure] = useState(false);
    const [showCalculate, setShowCalculate] = useState(false);
    const [showReferences, setShowReferences] = useState(false);
    // 値の表が使った連続体の線（読み込んだ値の高さ）: { key: トレースの番号, line: { x, y } }
    const [continua, setContinua] = useState([]);

    // アップデート関連
    // 関連付け・起動引数で渡されたファイル。データタイプを選ぶまで保留する
    // アップデートの確認・ダウンロード・ダイアログ表示（Electron のときだけ動く）
    const {
        updateStatus,
        updateInfo,
        downloadProgress,
        updateError,
        platform,
        showUpdateDialog,
        setShowUpdateDialog,
        handleCheckUpdate,
        handleDownloadUpdate,
    } = useUpdater();
    const [pendingOpenFiles, setPendingOpenFiles] = useState([]);

    const onRelayout = useCallback((ev) => {
        const haveX =
            ev['xaxis.range[0]'] !== undefined &&
            ev['xaxis.range[1]'] !== undefined;
        const haveY =
            ev['yaxis.range[0]'] !== undefined &&
            ev['yaxis.range[1]'] !== undefined;
        if (haveX)
            setXRange([
                Number(ev['xaxis.range[0]']),
                Number(ev['xaxis.range[1]']),
            ]);
        // ダブルクリックなどで自動に戻ったら、範囲の指定も消す。残すと画面と食い違ったまま
        // 規格化・Auto-fit Y・次の描画に使われる
        else if (ev['xaxis.autorange']) setXRange(null);
        if (haveY)
            setYRange([
                Number(ev['yaxis.range[0]']),
                Number(ev['yaxis.range[1]']),
            ]);
        else if (ev['yaxis.autorange']) setYRange(null);
    }, []);

    // 全部外したら、答え済みのヘッダーも忘れる。残すと、同じ種類のファイルを開き直したときに
    // 軸ラベルが直前のデータのまま変わらない
    const hasEntries = entries.length > 0;
    React.useEffect(() => {
        if (!hasEntries) setSeenHeaders([]);
    }, [hasEntries]);

    // units は files と同じ並びの単位（'nm' | 'um'）。聞いていないファイルは undefined
    const parseAndAddFiles = useCallback(
        (files, units = []) => {
            if (!files?.length) return;
            const newTraces = [];
            const newInfos = [];
            const newGroupIds = [];
            const detectedHeaders = [];
            const newVisibility = []; // 既定 true。OPUS Series で raw を隠す等の用途で個別指定

            // 形式ごとの読み込みは lib/fileLoaders.js。ここでは結果を集めて副作用だけを反映する。
            // 読み込み完了は非同期順なのでここでは色を割り当てず、後でファイル名昇順に確定する
            // .tab は .xml のメタで読むので、一緒に開かれた .xml を先に読み終える
            const isXml = (file) => /\.xml$/i.test(file.name);
            const newMeta = {};
            const metaLoaded = Promise.all(
                files.filter(isXml).map(async (file) => {
                    const { relabMeta: meta } = await loadFile(file, {
                        presetSelected,
                    });
                    if (meta) newMeta[meta.tabFileName.toLowerCase()] = meta;
                }),
            ).then(() => setRelabMeta((prev) => ({ ...prev, ...newMeta })));
            const tasks = files.map(async (file, fileIdx) => {
                if (isXml(file)) return metaLoaded;
                if (/\.tab$/i.test(file.name)) await metaLoaded;
                const result = await loadFile(file, {
                    presetSelected,
                    unitOverride: units[fileIdx] ?? null,
                    relabMeta: { ...relabMeta, ...newMeta },
                });
                for (const item of result.items) {
                    newTraces.push({
                        x: item.x,
                        y: item.y,
                        type: 'scattergl',
                        mode: 'lines',
                        line: { width: 1.5 },
                        name: item.name,
                    });
                    newInfos.push(file.name);
                    newGroupIds.push(activeGroupId);
                    detectedHeaders.push(item.header);
                    newVisibility.push(item.visible);
                }
                if (result.labels && !lockedLabels) {
                    setXLabel(result.labels.x);
                    setYLabel(result.labels.y);
                }
            });

            Promise.all(tasks).then(() => {
                // 1) ファイル名昇順に色を割り当て（グループ別カラーカウンタを進める）
                const ascIndices = newInfos
                    .map((_, i) => i)
                    .sort((a, b) => {
                        const fa = String(newInfos[a]).toLowerCase();
                        const fb = String(newInfos[b]).toLowerCase();
                        return fa < fb ? -1 : fa > fb ? 1 : 0;
                    });
                for (const i of ascIndices) {
                    const gid = newGroupIds[i];
                    const cIdx = groupColorCountersRef.current[gid] ?? 0;
                    groupColorCountersRef.current[gid] = cIdx + 1;
                    newTraces[i] = {
                        ...newTraces[i],
                        line: {
                            ...newTraces[i].line,
                            color: palette[cIdx % palette.length],
                        },
                    };
                }
                // 2) 内部配列の順序はファイル名の降順（既存の挙動を維持）
                const indices = newInfos.map((_, i) => i);
                indices.sort((a, b) => {
                    const fa = String(newInfos[a]).toLowerCase();
                    const fb = String(newInfos[b]).toLowerCase();
                    if (fa < fb) return 1;
                    if (fa > fb) return -1;
                    return 0;
                });
                const sortedTraces = indices.map((i) => newTraces[i]);
                const sortedInfos = indices.map((i) => newInfos[i]);
                const sortedGroupIds = indices.map((i) => newGroupIds[i]);
                const sortedHeaders = indices.map((i) => detectedHeaders[i]);
                const sortedVisibility = indices.map(
                    (i) => newVisibility[i] !== false,
                );

                // wavenumber ヘッダーを含むトレースの位置 (sorted 配列内)
                const wnIndices = [];
                for (let i = 0; i < sortedHeaders.length; i++) {
                    const h = sortedHeaders[i];
                    if (h && /wavenumber/i.test(h.xLabel)) wnIndices.push(i);
                }

                const commit = (convertWavenumber) => {
                    const finalTraces =
                        convertWavenumber && wnIndices.length
                            ? sortedTraces.map((t, i) => {
                                  if (!wnIndices.includes(i)) return t;
                                  const newX = t.x.map((v) =>
                                      Number.isFinite(v) && v !== 0
                                          ? 10000 / v
                                          : NaN,
                                  );
                                  return { ...t, x: newX };
                              })
                            : sortedTraces;

                    setEntries((prev) => [
                        ...prev,
                        ...finalTraces.map((trace, i) => ({
                            trace,
                            file: sortedInfos[i],
                            visible: sortedVisibility[i],
                            groupId: sortedGroupIds[i],
                        })),
                    ]);

                    // ヘッダー処理: 変換した場合は wavenumber → Wavelength (μm) 相当に置換
                    if (!lockedLabels) {
                        const effHeaders = sortedHeaders.map((h) => {
                            if (!h) return h;
                            if (
                                convertWavenumber &&
                                /wavenumber/i.test(h.xLabel)
                            ) {
                                return {
                                    xLabel: 'Wavelength (μm)',
                                    yLabel: h.yLabel,
                                };
                            }
                            return h;
                        });
                        const valid = effHeaders.filter((h) => h);
                        if (valid.length) {
                            const unique = [];
                            for (const h of valid)
                                if (
                                    !unique.find(
                                        (u) =>
                                            u.xLabel === h.xLabel &&
                                            u.yLabel === h.yLabel,
                                    )
                                )
                                    unique.push(h);
                            const isCurrent = (h) =>
                                h.xLabel === xLabel && h.yLabel === yLabel;
                            const isSeen = (h) =>
                                seenHeaders.some(
                                    (s) =>
                                        s.xLabel === h.xLabel &&
                                        s.yLabel === h.yLabel,
                                );
                            const novel = unique.filter(
                                (h) => !isCurrent(h) && !isSeen(h),
                            );
                            if (novel.length === 1) {
                                setXLabel(novel[0].xLabel);
                                setYLabel(novel[0].yLabel);
                                setSeenHeaders((prev) => [...prev, novel[0]]);
                            } else if (novel.length > 1) {
                                setHeaderCandidates(novel);
                                setShowHeaderDialog(true);
                            }
                        }
                    }
                    const addedNames = new Set(sortedInfos);
                    const failedNames = files
                        .filter((f) => {
                            const ext = f.name.toLowerCase().split('.').pop();
                            if (ext === 'xml') return false;
                            return !addedNames.has(f.name);
                        })
                        .map((f) => f.name);
                    // 規格化中に足したスペクトルが規格化できないと、元の値のまま並んでしまう
                    const skippedNames =
                        normalizationMode === 'wavelength'
                            ? sortedInfos.filter(
                                  (_, i) =>
                                      sortedVisibility[i] &&
                                      !normalizeAtX(
                                          finalTraces[i].x,
                                          finalTraces[i].y,
                                          normalizationWavelength,
                                      ),
                              )
                            : [];
                    if (failedNames.length > 0 || skippedNames.length > 0) {
                        // 前の失敗の通知がまだ出ていれば、その名前も残す
                        setNotice((prev) => {
                            const failed = [
                                ...(prev?.failedNames ?? []),
                                ...failedNames,
                            ];
                            const messages = [];
                            if (failed.length === 1)
                                messages.push(`Failed to parse: ${failed[0]}`);
                            else if (failed.length > 1)
                                messages.push(
                                    `Failed to parse ${failed.length} files: ${failed.join(', ')}`,
                                );
                            if (skippedNames.length > 0)
                                messages.push(
                                    notNormalizedMessage(
                                        skippedNames,
                                        normalizationWavelength,
                                    ),
                                );
                            return {
                                type: failed.length > 0 ? 'error' : 'warning',
                                message: messages.join(' / '),
                                failedNames: failed,
                                id: Date.now(),
                            };
                        });
                    }
                    setXRange(null);
                    setYRange(null);
                };

                if (wnIndices.length > 0) {
                    const n = wnIndices.length;
                    const wnNames = wnIndices.map((i) => sortedInfos[i]);
                    requestConfirm({
                        title: 'Convert Wavenumber to Wavelength?',
                        body: `${n} ${n === 1 ? 'file has' : 'files have'} a Wavenumber header: ${wnNames.reverse().join(', ')}\nConvert X values from cm⁻¹ to Wavelength (μm) using λ = 10000 / ν?`,
                        confirmLabel: 'Convert',
                        cancelLabel: 'Keep as-is',
                        danger: false,
                        onConfirm: () => commit(true),
                        onDismiss: () => commit(false),
                    });
                } else {
                    commit(false);
                }
            });
        },
        [
            relabMeta,
            lockedLabels,
            presetSelected,
            activeGroupId,
            xLabel,
            yLabel,
            seenHeaders,
            requestConfirm,
            normalizationMode,
            normalizationWavelength,
        ],
    );

    const classifyAndAddFiles = useCallback(
        (files) => {
            if (!files.length) return;
            // 単位も軸も Data Type で決まるので、選ばれるまで読まずに待つ
            if (!presetSelected) {
                setPendingOpenFiles((prev) => [...prev, ...files]);
                return;
            }
            if (presetSelected !== 'wavelength-reflectance') {
                parseAndAddFiles(files);
                return;
            }
            const immediate = [];
            const needsUnit = [];
            for (const f of files) {
                const ext = f.name.toLowerCase().split('.').pop();
                // OPUS バイナリは DXU で単位が一意に決まるので nm/μm 確認をスキップ
                if (
                    ext === 'tab' ||
                    ext === 'dpt' ||
                    ext === 'xml' ||
                    isOpusExtension(ext)
                )
                    immediate.push(f);
                else needsUnit.push(f);
            }
            if (needsUnit.length) {
                // ダイアログが出ている間に開かれた分は、聞いている途中の分に足す
                setUnitQueryFiles((prev) => [...prev, ...needsUnit]);
                setUnitSelections((prev) => [
                    ...prev,
                    ...needsUnit.map(() => 'um'),
                ]);
                setUnitDialogVisible(true);
                setImmediateReflectanceFiles((prev) => [...prev, ...immediate]);
            } else {
                parseAndAddFiles(immediate);
            }
        },
        [presetSelected, parseAndAddFiles],
    );

    const handleFiles = useCallback(
        (e) => {
            classifyAndAddFiles(Array.from(e.target.files || []));
        },
        [classifyAndAddFiles],
    );

    // 選んだ行の表示を変える（visible を省くと反転）。手で選び直したら、
    // グループを隠す前の選び方（shownBeforeHide）は忘れる
    const chooseVisibility = useCallback((indices, visible) => {
        const targets = new Set(indices);
        setEntries((prev) => {
            const groupIds = new Set(indices.map((i) => prev[i]?.groupId));
            return prev.map((e, i) =>
                groupIds.has(e.groupId)
                    ? {
                          ...e,
                          visible: targets.has(i)
                              ? (visible ?? !e.visible)
                              : e.visible,
                          shownBeforeHide: undefined,
                      }
                    : e,
            );
        });
    }, []);

    // 名前を空にしたら、読み込んだときの名前に戻す
    const renameSpectrum = (idx, name) => {
        setEntries((prev) =>
            prev.map((e, i) => {
                if (i !== idx) return e;
                const loadedName = e.loadedName ?? e.trace.name;
                return {
                    ...e,
                    loadedName,
                    trace: { ...e.trace, name: name.trim() || loadedName },
                };
            }),
        );
    };

    // グループの全部を隠す / 戻す。隠す直前の選び方を entry に覚え、戻すときに使う。
    // 手で全部外してあったなら戻す先が無いので、全部を表示する
    const isGroupHidden = (groupId) => {
        const members = entries.filter((e) => e.groupId === groupId);
        return members.length > 0 && members.every((e) => !e.visible);
    };
    const toggleGroupHidden = (groupId) => {
        const hidden = isGroupHidden(groupId);
        const remembered = entries.some(
            (e) => e.groupId === groupId && e.shownBeforeHide,
        );
        setEntries((prev) =>
            prev.map((e) => {
                if (e.groupId !== groupId) return e;
                // 隠している間に足されたファイルがあっても、前の選び方を残す
                if (!hidden)
                    return {
                        ...e,
                        visible: false,
                        shownBeforeHide: e.visible || e.shownBeforeHide,
                    };
                const { shownBeforeHide, ...rest } = e;
                return {
                    ...rest,
                    visible: remembered ? shownBeforeHide === true : true,
                };
            }),
        );
    };

    // 指定インデックス群を一括 unload（Undo 付き）。グループヘッダの × ボタン用
    const unloadIndices = useCallback(
        (indices, displayLabel) => {
            if (!indices.length) return;
            const sorted = [...indices].sort((a, b) => a - b);
            const members = sorted.map((idx) => ({ entry: entries[idx], idx }));
            const colorCounters = { ...groupColorCountersRef.current };
            const toRemove = new Set(sorted);
            setEntries((prev) => prev.filter((_, i) => !toRemove.has(i)));
            // 小さい index から順に元の位置へ差し戻す
            const insertAll = (arr) => {
                const next = [...arr];
                for (const m of members)
                    next.splice(Math.min(m.idx, next.length), 0, m.entry);
                return next;
            };
            setNotice({
                type: 'info',
                message: `Unloaded "${displayLabel}" (${members.length} traces)`,
                actionLabel: 'Undo',
                actionFn: () => {
                    setEntries((prev) => insertAll(prev));
                    groupColorCountersRef.current = colorCounters;
                    setNotice(null);
                },
                id: Date.now(),
            });
        },
        [entries],
    );

    const toggleFileExpanded = useCallback((fname) => {
        setExpandedFiles((prev) => {
            const next = new Set(prev);
            if (next.has(fname)) next.delete(fname);
            else next.add(fname);
            return next;
        });
    }, []);
    const clearAll = useCallback(() => {
        if (!traces.length) return;
        requestConfirm({
            title: 'Unload all spectra?',
            body: 'All loaded spectra will be unloaded from the viewer.',
            confirmLabel: 'Unload',
            danger: true,
            onConfirm: () => {
                setEntries([]);
                setXRange(null);
                setYRange(null);
                setRelabMeta({});
                groupColorCountersRef.current = {};
            },
        });
    }, [traces.length, requestConfirm]);
    const resetZoom = useCallback(() => {
        setXRange(null);
        setYRange(null);
        // Plotly 内部 autorange も明示的に戻す（onRelayout 経由で state が更新されないケースに備え）
        const plotEl = getPlotEl();
        if (plotEl && window.Plotly) {
            try {
                window.Plotly.relayout(plotEl, {
                    'xaxis.autorange': true,
                    'yaxis.autorange': true,
                });
            } catch {}
        }
        setPlotIsZoomed(false);
    }, [getPlotEl]);

    // 凡例のドラッグ＆ドロップ並び替え。画面に出ている順の中で 1 行だけ動かし、
    // その順を今のグループの entries に書き戻して custom モードへ切り替える
    const reorderLegendItem = (fromIdx, toIdx, position) => {
        if (fromIdx === toIdx) return;
        const shown = legendFiles.flatMap((f) => f.members);
        const order = shown.filter((i) => i !== fromIdx);
        const at = order.indexOf(toIdx) + (position === 'after' ? 1 : 0);
        order.splice(at, 0, fromIdx);
        const slots = [...shown].sort((a, b) => a - b);
        setEntries((prev) => {
            const next = [...prev];
            slots.forEach((slot, k) => {
                next[slot] = prev[order[k]];
            });
            return next;
        });
        setLegendSortKey('custom');
    };

    const nextGroupNumber = () => {
        const nums = groups
            .map((gr) => Number(gr.id))
            .filter((n) => Number.isFinite(n));
        return nums.length ? Math.max(...nums) + 1 : 1;
    };
    // グループを足して id を返す。グループが無い間に読み込んだ分は、そこへ入れる
    const addGroup = (name, number = nextGroupNumber()) => {
        const id = String(number);
        setGroups((prev) => [...prev, { id, name: name ?? id }]);
        if (activeGroupId === null) {
            const counters = groupColorCountersRef.current;
            counters[id] = counters[null] ?? 0;
            setEntries((prev) =>
                prev.map((en) =>
                    en.groupId === null ? { ...en, groupId: id } : en,
                ),
            );
        }
        return id;
    };

    const uniqueFileName = (name, taken) => {
        let file = name;
        for (let n = 2; taken.has(file); n++) file = `${name} (${n})`;
        taken.add(file);
        return file;
    };

    // グループの色の順番を 1 つ進めて、次の色を返す
    const takeColor = (groupId) => {
        const counters = groupColorCountersRef.current;
        const used = counters[groupId] ?? 0;
        counters[groupId] = used + 1;
        return palette[used % palette.length];
    };

    // ファイルから読んだのではないスペクトルを足す。items は { name, color, x, y, meta }
    const addSpectra = (items, groupId) => {
        const build = ({ name, color, x, y, meta }, taken) => {
            const file = uniqueFileName(name, taken);
            return {
                trace: {
                    x,
                    y,
                    type: 'scattergl',
                    mode: 'lines',
                    line: { width: 1.5, color },
                    name: file,
                    meta,
                },
                file,
                visible: true,
                groupId,
            };
        };
        // 同じ参照が今のグループにもうあれば、足さずに表示する
        const isSame = (e, item) =>
            item.meta?.referenceId !== undefined &&
            e.groupId === groupId &&
            e.trace.meta?.referenceId === item.meta.referenceId;
        // 重なりは最新の一覧で見る。続けて押したときに 2 本入るのを防ぐ
        setEntries((prev) => {
            const taken = new Set(prev.map((e) => e.file));
            return [
                ...prev.map((e) =>
                    items.some((item) => isSame(e, item))
                        ? { ...e, visible: true }
                        : e,
                ),
                ...items
                    .filter((item) => !prev.some((e) => isSame(e, item)))
                    .map((item) => build(item, taken)),
            ];
        });
        const skipped =
            normalizationMode === 'wavelength'
                ? items.filter(
                      ({ x, y }) =>
                          !normalizeAtX(x, y, normalizationWavelength),
                  )
                : [];
        if (skipped.length > 0)
            setNotice({
                type: 'warning',
                message: notNormalizedMessage(
                    skipped.map((s) => s.name),
                    normalizationWavelength,
                ),
                id: Date.now(),
            });
    };

    const noOverlap = (names) =>
        setNotice({
            type: 'warning',
            message: `No overlapping x range: ${names.join(', ')}`,
            id: Date.now(),
        });

    const combineSpectra = (quantity, targets, b) => {
        const { group, sign } = QUANTITIES[quantity];
        const results = targets.map((a) => ({
            name: `${a.name} ${sign} ${b.name}`,
            color: a.color,
            meta: { quantity },
            ...combine(a, b, quantity),
        }));
        const made = results.filter((r) => r.x);
        if (made.length < results.length)
            noOverlap(results.filter((r) => !r.x).map((r) => r.name));
        if (!made.length) return;
        // グループが無ければ、元のスペクトルを入れるグループを先に作る
        const first = nextGroupNumber();
        if (activeGroupId === null) addGroup();
        const groupId =
            groups.find((g) => g.name === group)?.id ??
            addGroup(group, activeGroupId === null ? first + 1 : first);
        addSpectra(made, groupId);
        setActiveGroupId(groupId);
        setYRange(null);
    };

    const addMean = (spectra) => {
        const result = meanAndSpread(spectra);
        if (!result) {
            noOverlap(spectra.map((s) => s.name));
            return;
        }
        const kinds = new Set(spectra.map((s) => s.meta?.quantity));
        addSpectra(
            [
                {
                    name: `Mean of ${spectra.length}`,
                    color: takeColor(activeGroupId),
                    x: result.x,
                    y: result.y,
                    meta: {
                        sd: result.sd,
                        quantity: kinds.size === 1 ? [...kinds][0] : undefined,
                    },
                },
            ],
            activeGroupId,
        );
    };

    const addReference = ({ id, name, x, y, meta }) =>
        addSpectra(
            [
                {
                    name,
                    x,
                    y,
                    meta: { ...meta, referenceId: id },
                    color: takeColor(activeGroupId),
                },
            ],
            activeGroupId,
        );
    const reportReferenceError = useCallback(
        (err) =>
            setNotice({
                type: 'error',
                message: `Reference spectra: ${err.message}`,
                id: Date.now(),
            }),
        [],
    );

    const applyInlineRange = useCallback(
        (axis) => {
            const parseOrNull = (s) => {
                const t = String(s ?? '').trim();
                if (t === '') return null;
                const v = parseFloat(t);
                return Number.isFinite(v) ? v : null;
            };
            const fullLayout = getPlotEl()?._fullLayout;
            const label = axis.toUpperCase();
            if (axis === 'x') {
                const cur = fullLayout?.xaxis?.range;
                const minVal = parseOrNull(xMinInput);
                const maxVal = parseOrNull(xMaxInput);
                const min =
                    minVal != null ? minVal : cur ? Number(cur[0]) : null;
                const max =
                    maxVal != null ? maxVal : cur ? Number(cur[1]) : null;
                if (Number.isFinite(min) && Number.isFinite(max) && min < max) {
                    setXRange([min, max]);
                } else {
                    setNotice({
                        type: 'warning',
                        message: `Invalid ${label} range: minimum must be less than maximum.`,
                        id: Date.now(),
                    });
                }
            } else if (axis === 'y') {
                const cur = fullLayout?.yaxis?.range;
                const minVal = parseOrNull(yMinInput);
                const maxVal = parseOrNull(yMaxInput);
                const min =
                    minVal != null ? minVal : cur ? Number(cur[0]) : null;
                const max =
                    maxVal != null ? maxVal : cur ? Number(cur[1]) : null;
                if (Number.isFinite(min) && Number.isFinite(max) && min < max) {
                    setYRange([min, max]);
                } else {
                    setNotice({
                        type: 'warning',
                        message: `Invalid ${label} range: minimum must be less than maximum.`,
                        id: Date.now(),
                    });
                }
            }
        },
        [xMinInput, xMaxInput, yMinInput, yMaxInput, getPlotEl],
    );

    const handleRangeKeyDown = useCallback(
        (axis, e) => {
            if (e.key === 'Enter') {
                applyInlineRange(axis);
            }
        },
        [applyInlineRange],
    );

    // カラーピッカーはユーザー操作（ダブルクリック）の処理中でしか開けない。
    // state の更新関数の中で click() すると、React が描画時まで実行を遅らせたときに
    // "A user gesture is required" で開かなくなるので、ここで直接開く。
    const changeColor = useCallback(
        (idx) => {
            const input = document.createElement('input');
            input.type = 'color';
            input.value = traces[idx]?.line?.color || '#000000';
            input.onchange = (e) => {
                const c = e.target.value;
                setEntries((p) =>
                    p.map((en, i) => (i === idx ? withTraceColor(en, c) : en)),
                );
            };
            input.click();
        },
        [traces],
    );

    // カラーサイクル上の次の色へ遷移（palette 外の色からは palette[0] へ）
    const cycleColor = useCallback((idx) => {
        setEntries((prev) => {
            const cur = prev[idx]?.trace?.line?.color;
            const curIdx = palette.indexOf(cur);
            const nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % palette.length;
            return prev.map((en, i) =>
                i === idx ? withTraceColor(en, palette[nextIdx]) : en,
            );
        });
    }, []);

    // シングルクリック=次の色 / ダブルクリック=カラーピッカー。クリックタイマー管理
    const colorClickTimerRef = useRef({});
    const handleColorClick = useCallback(
        (idx) => {
            if (colorClickTimerRef.current[idx])
                clearTimeout(colorClickTimerRef.current[idx]);
            colorClickTimerRef.current[idx] = setTimeout(() => {
                cycleColor(idx);
                delete colorClickTimerRef.current[idx];
            }, 250);
        },
        [cycleColor],
    );
    const handleColorDoubleClick = useCallback(
        (idx) => {
            if (colorClickTimerRef.current[idx]) {
                clearTimeout(colorClickTimerRef.current[idx]);
                delete colorClickTimerRef.current[idx];
            }
            changeColor(idx);
        },
        [changeColor],
    );

    // 規格化を適用した派生トレース
    const normalizedTraces = useMemo(() => {
        if (normalizationMode === 'none') return traces;
        return traces.map((t) => {
            if (!t.y?.length) return t;
            if (normalizationMode === 'max') {
                const scopeRange =
                    normalizationMaxScope === 'view' ? xRange : null;
                const newY = normalizeByMaxInRange(t.x, t.y, scopeRange);
                if (!newY || newY === t.y) return t;
                return { ...t, y: newY };
            }
            if (normalizationMode === 'minmax') {
                const scopeRange =
                    normalizationMaxScope === 'view' ? xRange : null;
                const newY = scaleToUnitInRange(t.x, t.y, scopeRange);
                if (!newY || newY === t.y) return t;
                return { ...t, y: newY };
            }
            if (normalizationMode === 'wavelength') {
                const newY = normalizeAtX(t.x, t.y, normalizationWavelength);
                if (!newY) return t;
                return { ...t, y: newY };
            }
            return t;
        });
    }, [
        traces,
        normalizationMode,
        normalizationWavelength,
        normalizationMaxScope,
        xRange,
    ]);

    const legendFiles = useMemo(
        () =>
            groupLegendFiles({
                filesInfo,
                traceGroupIds,
                activeGroupId,
                sortKey: legendSortKey,
                sortOrder: legendSortOrder,
            }),
        [
            filesInfo,
            traceGroupIds,
            activeGroupId,
            legendSortKey,
            legendSortOrder,
        ],
    );

    // 現在のグループで表示中のインデックス一覧（凡例の上から下の順）
    const visibleIndices = useMemo(
        () =>
            legendFiles
                .flatMap((f) => f.members)
                .filter((i) => visibility[i] !== false),
        [legendFiles, visibility],
    );

    // 値の表に出すスペクトル。規格化・スタックをする前の、読み込んだままの値を使う
    const measuredSpectra = useMemo(
        () =>
            visibleIndices.map((i) => ({
                key: i,
                name: traces[i].name || filesInfo[i],
                color: traces[i].line?.color,
                x: traces[i].x,
                y: traces[i].y,
                meta: traces[i].meta,
            })),
        [visibleIndices, traces, filesInfo],
    );

    // 表の出し入れと行数でプロットの高さが変わる。Plotly は window の resize で測り直す
    const measureRows = showMeasure ? visibleIndices.length : -1;
    // biome-ignore lint/correctness/useExhaustiveDependencies: 高さが変わるきっかけとして見る
    React.useEffect(() => {
        window.dispatchEvent(new Event('resize'));
    }, [measureRows]);

    // 現在のグループのみ表示 + スタック適用（単位高さにスケール後、順位 × offset を加算）
    const visibleTraces = useMemo(() => {
        return normalizedTraces.map((t, i) => {
            const visible =
                visibility[i] !== false && traceGroupIds[i] === activeGroupId;
            if (!visible) return { ...t, visible: false };
            if (!stackEnabled) return { ...t, visible: true };
            const scaled = scaleToUnitInView(t.x, t.y, xRange);
            // 凡例の一番上を、図でも一番上に置く。gap=0 なら上下の端が接する形 (step=1)。
            const rank = visibleIndices.length - 1 - visibleIndices.indexOf(i);
            const off = rank * (1 + stackGap);
            const y = off === 0 ? scaled : scaled.map((v) => v + off);
            return { ...t, visible: true, y };
        });
    }, [
        normalizedTraces,
        visibility,
        traceGroupIds,
        activeGroupId,
        stackEnabled,
        stackGap,
        visibleIndices,
        xRange,
    ]);

    // 平均に付ける ± 1 SD の線。凡例にも一覧にも出さない
    const spreadTraces = useMemo(
        () =>
            visibleIndices.flatMap((i) => {
                const { sd } = traces[i].meta ?? {};
                if (!sd) return [];
                return spreadLines(traces[i].y, visibleTraces[i].y, sd).map(
                    (y) => ({
                        ...visibleTraces[i],
                        y,
                        meta: undefined,
                        showlegend: false,
                        line: { ...visibleTraces[i].line, width: 0.75 },
                        opacity: 0.6,
                    }),
                );
            }),
        [visibleIndices, traces, visibleTraces],
    );
    const continuumTraces = useMemo(
        () =>
            continua
                .filter(({ key }) => visibleIndices.includes(key))
                .map(({ key, line }) => {
                    const { scale, offset } = displayScale(
                        traces[key].y,
                        visibleTraces[key].y,
                    );
                    return {
                        x: line.x,
                        y: line.y.map((v) =>
                            v === null ? null : scale * v + offset,
                        ),
                        type: 'scatter',
                        mode: 'lines',
                        showlegend: false,
                        line: {
                            color: traces[key].line.color,
                            width: 1,
                            dash: 'dash',
                        },
                    };
                }),
        [continua, visibleIndices, traces, visibleTraces],
    );
    // 凡例に出さない線。画面と書き出しの両方に足す
    const overlayTraces = useMemo(
        () => [...spreadTraces, ...continuumTraces],
        [spreadTraces, continuumTraces],
    );
    const plotData = useMemo(
        () => [...visibleTraces, ...overlayTraces],
        [visibleTraces, overlayTraces],
    );

    // 表示中が比だけ・差だけのときの、縦軸の名前と基準線
    const shownQuantity = useMemo(() => {
        const kinds = new Set(
            visibleIndices.map((i) => traces[i].meta?.quantity),
        );
        return kinds.size === 1 ? QUANTITIES[[...kinds][0]] : undefined;
    }, [visibleIndices, traces]);

    // 現在の X 表示範囲における可視トレースの y min/max に合わせて Y 軸を自動調整
    const autoFitY = useCallback(() => {
        let mn = Infinity,
            mx = -Infinity;
        for (const t of plotData) {
            if (t.visible === false || !t.x || !t.y || !t.x.length) continue;
            for (let j = 0; j < t.x.length; j++) {
                const x = t.x[j],
                    y = t.y[j];
                if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
                if (xRange && (x < xRange[0] || x > xRange[1])) continue;
                if (y < mn) mn = y;
                if (y > mx) mx = y;
            }
        }
        if (!Number.isFinite(mn) || !Number.isFinite(mx)) return;
        const span = mx - mn;
        const pad =
            span > 0 ? span * 0.05 : Math.max(Math.abs(mn) * 0.05, 1e-6);
        setYRange([mn - pad, mx + pad]);
    }, [plotData, xRange]);

    const onMouseMove = useCallback(
        (ev) => {
            if (animFrame.current) cancelAnimationFrame(animFrame.current);
            const plotEl = getPlotEl();
            if (!plotEl) return;
            const rect = plotEl.getBoundingClientRect();
            const px = ev.clientX - rect.left;
            const py = ev.clientY - rect.top;
            animFrame.current = requestAnimationFrame(() =>
                setCross({
                    x: Math.max(0, Math.min(rect.width, px)),
                    y: Math.max(0, Math.min(rect.height, py)),
                }),
            );
        },
        [getPlotEl],
    );

    React.useEffect(() => {
        const plotEl = getPlotEl();
        if (!plotEl) return;
        const move = (ev) => onMouseMove(ev);
        const leave = () => setCross({ x: null, y: null });
        plotEl.addEventListener('mousemove', move);
        plotEl.addEventListener('mouseleave', leave);
        return () => {
            plotEl.removeEventListener('mousemove', move);
            plotEl.removeEventListener('mouseleave', leave);
            cancelAnimationFrame(animFrame.current);
        };
    }, [onMouseMove, getPlotEl]);

    const dataCoord = useMemo(() => {
        const plotEl = getPlotEl();
        if (!plotEl || cross.x == null || cross.y == null)
            return { x: null, y: null };
        const gd = plotEl._fullLayout;
        if (!gd) return { x: null, y: null };
        const xaxis = gd.xaxis;
        const yaxis = gd.yaxis;
        const xv = xaxis.p2l ? xaxis.p2l(cross.x - xaxis._offset) : null;
        const yv = yaxis.p2l ? yaxis.p2l(cross.y - yaxis._offset) : null;
        return { x: xv, y: yv };
    }, [cross, getPlotEl]);

    const displayYLabel = useMemo(() => {
        // スタックは 1 本ずつ高さをそろえ直すので、規格化の違いは残らない
        const quantity = shownQuantity ? shownQuantity.label(yLabel) : yLabel;
        if (stackEnabled) return `${quantity} [Stacked]`;
        let base = quantity;
        if (normalizationMode === 'wavelength')
            base = `${quantity} (Normalized @ ${normalizationWavelength})`;
        else if (normalizationMode === 'max') {
            base =
                normalizationMaxScope === 'view'
                    ? `${quantity} (Normalized to max in view)`
                    : `${quantity} (Normalized to max)`;
        } else if (normalizationMode === 'minmax') {
            base =
                normalizationMaxScope === 'view'
                    ? `${quantity} (Min-Max in view)`
                    : `${quantity} (Min-Max [0, 1])`;
        }
        return base;
    }, [
        yLabel,
        shownQuantity,
        normalizationMode,
        normalizationWavelength,
        normalizationMaxScope,
        stackEnabled,
    ]);

    // 反射率と比では縦軸の大きさが違うので、切り替えたら縦の拡大を戻す
    // biome-ignore lint/correctness/useExhaustiveDependencies: 量が変わったことをきっかけにする
    React.useEffect(() => {
        setYRange(null);
    }, [shownQuantity]);

    // スタック中の縦軸は、本数と間隔（と ±1 SD の線）だけで決める。自動にすると、表示範囲の
    // 外の点や連続体の線に引きずられる。高さは横の範囲に合わせてそろえ直すので、縦の拡大も
    // 受けない（枠で囲んだ高さと、拡大したあとの高さが合わなくなる）
    const stackRange = useMemo(() => {
        if (!stackEnabled || !visibleIndices.length) return null;
        let lo = 0;
        let hi = visibleIndices.length * (1 + stackGap) - stackGap;
        for (const t of spreadTraces)
            for (const v of t.y) {
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
        const pad = (hi - lo) * 0.03;
        return [lo - pad, hi + pad];
    }, [stackEnabled, stackGap, visibleIndices, spreadTraces]);
    const shownYRange = yRange ?? stackRange;

    // 規格化・スタックをすると、基準の高さの意味が無くなる
    const baseline =
        stackEnabled || normalizationMode !== 'none'
            ? undefined
            : shownQuantity?.baseline;

    const layout = useMemo(
        () => ({
            shapes:
                baseline === undefined
                    ? []
                    : [
                          {
                              type: 'line',
                              xref: 'paper',
                              x0: 0,
                              x1: 1,
                              y0: baseline,
                              y1: baseline,
                              line: {
                                  color: '#000000',
                                  width: 1,
                                  dash: 'dash',
                              },
                          },
                      ],
            paper_bgcolor: '#ffffff',
            plot_bgcolor: '#ffffff',
            margin: { l: 80, r: 30, t: 30, b: 70 },
            xaxis: {
                title: { text: xLabel, font: { size: 14 } },
                autorange: xRange == null,
                range: xRange ?? undefined,
                exponentformat: 'none',
                showexponent: 'none',
            },
            yaxis: {
                title: { text: displayYLabel, font: { size: 14 } },
                autorange: shownYRange == null,
                range: shownYRange ?? undefined,
                fixedrange: stackEnabled,
                exponentformat: 'none',
                showexponent: 'none',
                showticklabels: !stackEnabled,
            },
            showlegend: false,
            hovermode: false,
            dragmode: 'zoom',
        }),
        [xRange, shownYRange, xLabel, displayYLabel, stackEnabled, baseline],
    );

    const config = useMemo(
        () => ({
            displayModeBar: true,
            responsive: true,
            scrollZoom: true,
            doubleClick: 'reset',
            editable: false,
            staticPlot: false,
            // 未発表のデータを扱うので、Plotly Cloud へ送るボタンは出さない
            showSendToCloud: false,
        }),
        [],
    );

    const exportFigure = useCallback(
        async (format, scale) => {
            const gd = getPlotEl();
            const width = Math.round(gd?.clientWidth || 1200);
            const height = Math.round(gd?.clientHeight || 800);
            const full = gd?._fullLayout;
            const { data, layout: exportLayout } = buildExportFigure(
                // 図の凡例は、左パネルと同じ順に並べる
                [
                    ...visibleIndices.map((i) => visibleTraces[i]),
                    ...overlayTraces,
                ],
                layout,
                {
                    xRange: full?.xaxis?.range ?? xRange,
                    yRange: full?.yaxis?.range ?? yRange,
                },
            );
            const stamp = new Date()
                .toISOString()
                .slice(0, 16)
                .replace(/[-:]/g, '')
                .replace('T', '-');
            // 画面外に SVG レンダラのグラフを起こしてから書き出す
            const holder = document.createElement('div');
            holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;`;
            document.body.appendChild(holder);
            try {
                await Plotly.newPlot(holder, data, exportLayout, {
                    staticPlot: true,
                });
                // dtick も凡例の実寸も、一度描くまで決まらない
                const f = holder._fullLayout;
                const update = {};
                for (const ax of ['xaxis', 'yaxis']) {
                    const a = f?.[ax];
                    if (!a || a.ticks === '') continue;
                    const md = minorDtick(a.dtick);
                    update[`${ax}.minor.ticks`] =
                        md === undefined ? '' : 'outside';
                    if (md !== undefined) update[`${ax}.minor.dtick`] = md;
                }
                if (exportLayout.showlegend && f?.legend) {
                    const plotW = f.xaxis?._length || width;
                    const plotH = f.yaxis?._length || height;
                    const legendH = Math.min(
                        f.legend._height ?? 0,
                        f.legend._maxHeight ?? Number.POSITIVE_INFINITY,
                    );
                    const place = pickLegendPlacement(data, {
                        xRange: f.xaxis?.range,
                        yRange: f.yaxis?.range,
                        boxW: (f.legend._width ?? 0) / plotW,
                        boxH: legendH / plotH,
                        aspect: plotW / plotH,
                    });
                    if (place.clear) {
                        update['legend.orientation'] = 'v';
                        update['legend.x'] = place.x;
                        update['legend.y'] = place.y;
                        update['legend.xanchor'] = place.xanchor;
                        update['legend.yanchor'] = place.yanchor;
                    } else {
                        // 中に置ける空きが無い図（スタック・密なズーム）は
                        // プロットの上へ横並びで逃がす。幅は削られない
                        update['legend.orientation'] = 'h';
                        update['legend.x'] = 0;
                        update['legend.y'] = 1.02;
                        update['legend.xanchor'] = 'left';
                        update['legend.yanchor'] = 'bottom';
                        update['legend.borderwidth'] = 0;
                    }
                }
                await Plotly.relayout(holder, update);
                await Plotly.downloadImage(holder, {
                    format,
                    width,
                    height,
                    scale,
                    filename: `spectra_${stamp}`,
                });
                setNotice({
                    type: 'info',
                    message: `Exported as ${format.toUpperCase()}`,
                    id: Date.now(),
                });
            } catch (err) {
                setNotice({
                    type: 'error',
                    message: `Export failed: ${err.message}`,
                    id: Date.now(),
                });
            } finally {
                Plotly.purge(holder);
                holder.remove();
            }
        },
        [
            getPlotEl,
            visibleTraces,
            overlayTraces,
            visibleIndices,
            layout,
            xRange,
            yRange,
        ],
    );

    const selectHeader = useCallback((h) => {
        setXLabel(h.xLabel);
        setYLabel(h.yLabel);
        setSeenHeaders((prev) =>
            prev.some((s) => s.xLabel === h.xLabel && s.yLabel === h.yLabel)
                ? prev
                : [...prev, h],
        );
        setShowHeaderDialog(false);
        setHeaderCandidates([]);
    }, []);
    const applyLabelPreset = useCallback((preset) => {
        if (PRESET_LABELS[preset]) {
            setXLabel(PRESET_LABELS[preset].x);
            setYLabel(PRESET_LABELS[preset].y);
        }
        setShowLabelDialog(false);
    }, []);
    const applyCustomLabels = useCallback((xLbl, yLbl) => {
        setXLabel(xLbl);
        setYLabel(yLbl);
        setShowLabelDialog(false);
    }, []);

    React.useEffect(() => {
        if (!presetSelected || pendingOpenFiles.length === 0) return;
        const files = pendingOpenFiles;
        // 空配列で置き換えると、この間に届いたぶんを取りこぼす
        setPendingOpenFiles((prev) => prev.slice(files.length));
        classifyAndAddFiles(files);
    }, [presetSelected, pendingOpenFiles, classifyAndAddFiles]);

    const handleInitialPreset = useCallback(
        (preset) => {
            setPresetSelected(preset);
            if (preset !== 'auto') {
                if (PRESET_LABELS[preset]) {
                    setXLabel(PRESET_LABELS[preset].x);
                    setYLabel(PRESET_LABELS[preset].y);
                }
                setLockedLabels(true);
            } else {
                setLockedLabels(false);
            }
            setShowPresetDialog(false);
            // 関連付けから開かれたときはファイル選択を出さない（渡された分を読む）
            if (pendingOpenFiles.length > 0) return;
            setTimeout(() => {
                const input = document.getElementById('file-input');
                if (input) input.click();
            }, 0);
        },
        [pendingOpenFiles],
    );

    React.useEffect(() => {
        setXMinInput(String(xRange?.[0] ?? ''));
        setXMaxInput(String(xRange?.[1] ?? ''));
    }, [xRange]);
    React.useEffect(() => {
        setYMinInput(String(yRange?.[0] ?? ''));
        setYMaxInput(String(yRange?.[1] ?? ''));
    }, [yRange]);

    // 通知バナーは 8 秒で自動消去
    React.useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => {
            setNotice((prev) => (prev && prev.id === notice.id ? null : prev));
        }, 8000);
        return () => clearTimeout(timer);
    }, [notice]);

    // 空グループのカラーカウンタを削除（次に追加時は palette[0] から再開）
    React.useEffect(() => {
        // カウンタのキーは文字列。グループが無いとき（null）の分も残るよう、文字列でそろえる
        const inUse = new Set(traceGroupIds.map(String));
        for (const key of Object.keys(groupColorCountersRef.current)) {
            if (!inUse.has(key)) delete groupColorCountersRef.current[key];
        }
    }, [traceGroupIds]);

    // Plotly のズーム状態を直接監視（onRelayout prop が発火しないケースへの保険）
    // biome-ignore lint/correctness/useExhaustiveDependencies: traces.length は意図的。本数が変わると Plotly が描画要素を作り直すため、リスナーを貼り直す必要がある
    React.useEffect(() => {
        const plotEl = getPlotEl();
        if (!plotEl) return;
        const update = () => {
            const fl = plotEl._fullLayout;
            if (!fl) return;
            const xAuto = fl.xaxis?.autorange !== false;
            const yAuto = fl.yaxis?.fixedrange || fl.yaxis?.autorange !== false;
            setPlotIsZoomed(!xAuto || !yAuto);
        };
        if (typeof plotEl.on === 'function') {
            plotEl.on('plotly_relayout', update);
            plotEl.on('plotly_relayouting', update);
            plotEl.on('plotly_afterplot', update);
        }
        update();
        return () => {
            if (typeof plotEl.removeListener === 'function') {
                plotEl.removeListener('plotly_relayout', update);
                plotEl.removeListener('plotly_relayouting', update);
                plotEl.removeListener('plotly_afterplot', update);
            }
        };
    }, [traces.length, getPlotEl]);

    // グループコンテキストメニュー: メニュー外クリックで閉じる
    React.useEffect(() => {
        if (!groupContextMenu.visible) return;
        const handler = (e) => {
            const menuEl = document.querySelector('.context-menu');
            if (menuEl?.contains(e.target)) return;
            setGroupContextMenu({ visible: false, x: 0, y: 0, groupId: null });
        };
        document.addEventListener('click', handler);
        return () => document.removeEventListener('click', handler);
    }, [groupContextMenu.visible]);

    // 関連付けから開かれたファイルを受け取る。
    // 起動直後は購読前に送られることがあるので、貯まっている分も取りに行く。
    React.useEffect(() => {
        if (!window.electronAPI?.takePendingFiles) return;
        const toFiles = (payload) =>
            (payload ?? []).map(
                (f) => new File([new Uint8Array(f.data)], f.name),
            );
        // take-pending-files は破壊的な読み出しなので、途中で unmount されても
        // 捨てない（開発時の StrictMode 二重マウントでファイルが消えるのを防ぐ）
        window.electronAPI
            .takePendingFiles()
            .then((payload) => {
                const files = toFiles(payload);
                if (files.length)
                    setPendingOpenFiles((prev) => [...prev, ...files]);
            })
            .catch(() => {
                // 取得できなくても通常の読み込み手段は残る
            });
        const cleanup = window.electronAPI.onOpenFiles?.((payload) => {
            const files = toFiles(payload);
            if (files.length)
                setPendingOpenFiles((prev) => [...prev, ...files]);
        });
        return () => {
            cleanup?.();
        };
    }, []);

    // 凡例からドラッグしたスペクトルの番号。ファイルや文字のドラッグなら null
    // （ファイルでは getData が空文字を返し、Number('') は 0 になるので先に除く）
    const draggedTraceIndex = (e) => {
        if (e.dataTransfer.files?.length) return null;
        const text = e.dataTransfer.getData('text/plain');
        return /^\d+$/.test(text) && traces[text] ? Number(text) : null;
    };

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: ファイルのドロップ領域。クリック操作ではなく、キーボードからは同等機能のファイル選択ボタンを用意している
        <div
            className="app"
            onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingFiles(true);
            }}
            onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingFiles(false);
            }}
            onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingFiles(false);
                classifyAndAddFiles(Array.from(e.dataTransfer?.files || []));
            }}
            style={{
                outline: isDraggingFiles ? '3px dashed #66a3ff' : 'none',
                outlineOffset: isDraggingFiles ? 6 : 0,
            }}
        >
            <div className="toolbar" style={{ position: 'relative' }}>
                <div className="toolbar-icon-buttons">
                    <IconButton
                        onClick={() =>
                            document.getElementById('file-input').click()
                        }
                        disabled={!presetSelected}
                        title={
                            !presetSelected
                                ? 'Add Files — select a data type first'
                                : 'Add Files'
                        }
                    >
                        <AddFileIcon />
                    </IconButton>
                    <IconButton onClick={clearAll} title="Unload All">
                        <UnloadIcon />
                    </IconButton>
                    <IconButton
                        onClick={resetZoom}
                        disabled={
                            xRange == null && yRange == null && !plotIsZoomed
                        }
                        title={
                            xRange == null && yRange == null && !plotIsZoomed
                                ? 'Already auto-scaled'
                                : 'Reset Zoom'
                        }
                    >
                        <ZoomResetIcon />
                    </IconButton>
                    <IconButton
                        onClick={autoFitY}
                        disabled={visibleIndices.length === 0}
                        title={
                            visibleIndices.length === 0
                                ? 'No visible spectra to fit'
                                : 'Auto-fit Y (to current X range)'
                        }
                    >
                        <AutoFitYIcon />
                    </IconButton>
                    <IconButton
                        onClick={() => setShowLabelDialog(true)}
                        title="Axis Labels"
                    >
                        <LabelIcon />
                    </IconButton>
                    <div
                        style={{ position: 'relative', display: 'inline-flex' }}
                    >
                        <IconButton
                            onClick={() => setShowNormalizationDialog(true)}
                            title={
                                normalizationMode === 'none'
                                    ? 'Normalize spectra'
                                    : `Active: ${
                                          normalizationMode === 'max'
                                              ? normalizationMaxScope === 'view'
                                                  ? 'Max (in view)'
                                                  : 'Max (full range)'
                                              : normalizationMode === 'minmax'
                                                ? (
                                                      normalizationMaxScope ===
                                                      'view'
                                                          ? 'Min-Max (in view)'
                                                          : 'Min-Max (full range)'
                                                  )
                                                : `x = ${normalizationWavelength}`
                                      }`
                            }
                        >
                            <NormalizeIcon />
                        </IconButton>
                        {normalizationMode !== 'none' && (
                            <span
                                style={{
                                    position: 'absolute',
                                    top: 4,
                                    right: 4,
                                    width: 8,
                                    height: 8,
                                    borderRadius: '50%',
                                    background: '#2196F3',
                                    pointerEvents: 'none',
                                }}
                            />
                        )}
                    </div>
                    <div
                        style={{ position: 'relative', display: 'inline-flex' }}
                    >
                        <IconButton
                            onClick={() => {
                                setStackEnabled(!stackEnabled);
                                setStackGap(0);
                                setYRange(null);
                            }}
                            title={
                                stackEnabled
                                    ? 'Turn off stacking'
                                    : 'Stack display'
                            }
                        >
                            <StackIcon />
                        </IconButton>
                        {stackEnabled && (
                            <span
                                style={{
                                    position: 'absolute',
                                    top: 4,
                                    right: 4,
                                    width: 8,
                                    height: 8,
                                    borderRadius: '50%',
                                    background: '#4caf50',
                                    pointerEvents: 'none',
                                }}
                            />
                        )}
                    </div>
                    <IconButton
                        onClick={() => setShowReferences((v) => !v)}
                        disabled={!presetSelected}
                        title={
                            showReferences
                                ? 'Hide reference spectra'
                                : 'Reference spectra'
                        }
                    >
                        <ReferenceIcon />
                    </IconButton>
                    <IconButton
                        onClick={() => setShowCalculate((v) => !v)}
                        disabled={visibleIndices.length === 0 && !showCalculate}
                        title={
                            showCalculate
                                ? 'Hide calculations'
                                : 'Calculate from spectra'
                        }
                    >
                        <CalculateIcon />
                    </IconButton>
                    <IconButton
                        onClick={() => setShowMeasure((v) => !v)}
                        disabled={visibleIndices.length === 0 && !showMeasure}
                        title={
                            showMeasure
                                ? 'Hide values at wavelengths'
                                : 'Values at wavelengths'
                        }
                    >
                        <TableIcon />
                    </IconButton>
                    <IconButton
                        onClick={() => setShowExportDialog(true)}
                        disabled={visibleIndices.length === 0}
                        title={
                            visibleIndices.length === 0
                                ? 'Export figure - no visible spectra'
                                : 'Export figure (SVG / PNG)'
                        }
                    >
                        <ExportIcon />
                    </IconButton>
                    {window.electronAPI && (
                        <div
                            style={{
                                position: 'relative',
                                display: 'inline-flex',
                            }}
                        >
                            <IconButton
                                onClick={handleCheckUpdate}
                                title={
                                    updateStatus === 'available'
                                        ? 'Update available'
                                        : 'Check for updates'
                                }
                            >
                                <UpdateIcon />
                            </IconButton>
                            {updateStatus === 'available' && (
                                <span
                                    style={{
                                        position: 'absolute',
                                        top: 4,
                                        right: 4,
                                        width: 8,
                                        height: 8,
                                        borderRadius: '50%',
                                        background: '#e33',
                                        pointerEvents: 'none',
                                    }}
                                />
                            )}
                        </div>
                    )}
                </div>
                <input
                    id="file-input"
                    type="file"
                    multiple
                    onChange={handleFiles}
                    onClick={(e) => {
                        e.target.value = '';
                    }}
                    style={{ display: 'none' }}
                />

                {Object.keys(relabMeta).length > 0 &&
                    (() => {
                        const n = Object.keys(relabMeta).length;
                        return (
                            <div
                                style={{
                                    marginLeft: 12,
                                    fontSize: 12,
                                    color: '#444',
                                }}
                            >{`RELAB metadata: ${n} ${n === 1 ? 'file' : 'files'}`}</div>
                        );
                    })()}
                <div className="inline-range-inputs">
                    <span>X:</span>
                    <input
                        type="number"
                        step="any"
                        value={xMinInput}
                        onChange={(e) => setXMinInput(e.target.value)}
                        onKeyDown={(e) => handleRangeKeyDown('x', e)}
                        placeholder="Min"
                    />
                    <span>~</span>
                    <input
                        type="number"
                        step="any"
                        value={xMaxInput}
                        onChange={(e) => setXMaxInput(e.target.value)}
                        onKeyDown={(e) => handleRangeKeyDown('x', e)}
                        placeholder="Max"
                    />
                    <span style={{ marginLeft: 12 }}>Y:</span>
                    <input
                        type="number"
                        step="any"
                        value={yMinInput}
                        onChange={(e) => setYMinInput(e.target.value)}
                        onKeyDown={(e) => handleRangeKeyDown('y', e)}
                        placeholder="Min"
                    />
                    <span>~</span>
                    <input
                        type="number"
                        step="any"
                        value={yMaxInput}
                        onChange={(e) => setYMaxInput(e.target.value)}
                        onKeyDown={(e) => handleRangeKeyDown('y', e)}
                        placeholder="Max"
                    />
                </div>

                <div
                    style={{
                        position: 'absolute',
                        top: 0,
                        right: 16,
                        bottom: 0,
                        display: 'flex',
                        alignItems: 'center',
                        fontSize: 18,
                        color: 'red',
                        whiteSpace: 'nowrap',
                        zIndex: 10,
                        pointerEvents: 'none',
                        height: '100%',
                    }}
                >
                    <span style={{ pointerEvents: 'auto' }}>
                        {(() => {
                            if (dataCoord.x == null || dataCoord.y == null)
                                return '—';
                            const xu = unitOf(xLabel);
                            const yu =
                                normalizationMode === 'none'
                                    ? unitOf(displayYLabel)
                                    : '';
                            return `X: ${dataCoord.x.toFixed(4)}${xu} · Y: ${dataCoord.y.toFixed(4)}${yu}`;
                        })()}
                    </span>
                </div>
            </div>
            <NoticeBanner notice={notice} onClose={() => setNotice(null)} />
            <div className="main-area">
                <div className="legend-panel">
                    {/* グループパネル（ドラッグ＆ドロップで移動/コピー） */}
                    <div className="group-panel">
                        {groups.map((g) => (
                            // biome-ignore lint/a11y/useKeyWithClickEvents: マウス前提のグループ操作（右クリックメニュー・スペクトルのドロップ先）。セマンティックな button 化は表示崩れを伴うため別途対応
                            // biome-ignore lint/a11y/noStaticElementInteractions: 同上
                            <div
                                key={g.id}
                                className={`group-item ${g.id === activeGroupId ? 'active' : ''} ${isGroupHidden(g.id) ? 'hide' : 'show'}`}
                                title={
                                    'Click: switch to this group (again: hide / show all)\nRight-click: menu\nDrop a spectrum here to move (Ctrl+drop to copy)'
                                }
                                onClick={() => {
                                    if (g.id === activeGroupId)
                                        toggleGroupHidden(g.id);
                                    else setActiveGroupId(g.id);
                                }}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    setGroupContextMenu({
                                        visible: true,
                                        x: e.clientX,
                                        y: e.clientY,
                                        groupId: g.id,
                                    });
                                }}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                    // ファイルなら、.app のドロップ処理が読み込む
                                    const idx = draggedTraceIndex(e);
                                    if (idx === null) return;
                                    const isCopy = e.ctrlKey;
                                    if (isCopy) {
                                        const src = traces[idx];
                                        const newColorIdx =
                                            groupColorCountersRef.current[
                                                g.id
                                            ] ?? 0;
                                        groupColorCountersRef.current[g.id] =
                                            newColorIdx + 1;
                                        const cloned = {
                                            ...src,
                                            line: {
                                                ...src.line,
                                                color: palette[
                                                    newColorIdx % palette.length
                                                ],
                                            },
                                        };
                                        setEntries((prev) => [
                                            ...prev,
                                            {
                                                trace: cloned,
                                                file: filesInfo[idx],
                                                loadedName:
                                                    entries[idx].loadedName,
                                                visible: true,
                                                groupId: g.id,
                                            },
                                        ]);
                                    } else {
                                        // 移動: 同一グループへのドロップは no-op
                                        if (traceGroupIds[idx] === g.id) return;
                                        // 移動先グループのカウンタから新しい色を割り当てる
                                        const targetColorIdx =
                                            groupColorCountersRef.current[
                                                g.id
                                            ] ?? 0;
                                        groupColorCountersRef.current[g.id] =
                                            targetColorIdx + 1;
                                        const newColor =
                                            palette[
                                                targetColorIdx % palette.length
                                            ];
                                        setEntries((prev) =>
                                            prev.map((en, i) =>
                                                i === idx
                                                    ? {
                                                          ...withTraceColor(
                                                              en,
                                                              newColor,
                                                          ),
                                                          groupId: g.id,
                                                      }
                                                    : en,
                                            ),
                                        );
                                    }
                                }}
                            >
                                {g.name}
                            </div>
                        ))}
                        <button
                            type="button"
                            className="group-add-btn"
                            title="Add new group"
                            onClick={() => {
                                setActiveGroupId(addGroup());
                            }}
                        >
                            +
                        </button>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                marginLeft: 'auto',
                            }}
                        >
                            <button
                                type="button"
                                className="icon-button"
                                title={
                                    legendSortKey === 'filename'
                                        ? 'Sorting by file name'
                                        : legendSortKey === 'ext'
                                          ? 'Sorting by extension'
                                          : 'Custom order (drag to reorder)'
                                }
                                onClick={() =>
                                    setLegendSortKey((prev) =>
                                        prev === 'filename'
                                            ? 'ext'
                                            : prev === 'ext'
                                              ? 'custom'
                                              : 'filename',
                                    )
                                }
                            >
                                {legendSortKey === 'filename' ? (
                                    <NameIcon />
                                ) : legendSortKey === 'ext' ? (
                                    <ExtIcon />
                                ) : (
                                    <CustomOrderIcon />
                                )}
                            </button>
                            <button
                                type="button"
                                className="icon-button"
                                title={
                                    legendSortKey === 'custom'
                                        ? 'Order set manually'
                                        : legendSortOrder === 'asc'
                                          ? 'Ascending'
                                          : 'Descending'
                                }
                                onClick={() =>
                                    setLegendSortOrder((prev) =>
                                        prev === 'asc' ? 'desc' : 'asc',
                                    )
                                }
                                disabled={legendSortKey === 'custom'}
                            >
                                {legendSortOrder === 'asc' ? (
                                    <ArrowUpIcon />
                                ) : (
                                    <ArrowDownIcon />
                                )}
                            </button>
                        </div>
                    </div>

                    {showReferences && (
                        <ReferencePanel
                            spectra={measuredSpectra}
                            preset={presetSelected}
                            onAdd={addReference}
                            onConfirm={requestConfirm}
                            onError={reportReferenceError}
                        />
                    )}
                    {showCalculate && (
                        <CalculatePanel
                            spectra={measuredSpectra}
                            onCombine={combineSpectra}
                            onMean={addMean}
                        />
                    )}
                    {stackEnabled && (
                        <StackPanel gap={stackGap} onGapChange={setStackGap} />
                    )}
                    <div className="legend-scroll">
                        {(() => {
                            // 単発 item のレンダラ（既存挙動を維持）
                            const renderItem = (idx, indented = false) => {
                                const trace = traces[idx];
                                const isDragOver =
                                    dragOverLegend &&
                                    dragOverLegend.idx === idx;
                                const classes = ['legend-item'];
                                if (indented) classes.push('indented');
                                if (
                                    isDragOver &&
                                    dragOverLegend.position === 'before'
                                )
                                    classes.push('drag-over-before');
                                if (
                                    isDragOver &&
                                    dragOverLegend.position === 'after'
                                )
                                    classes.push('drag-over-after');
                                return (
                                    // biome-ignore lint/a11y/noStaticElementInteractions: ドラッグ＆ドロップによる並べ替え専用。キーボードでの等価操作は存在しない
                                    <div
                                        key={idx}
                                        className={classes.join(' ')}
                                        title={
                                            'Drag to a group to move (Ctrl+drag to copy) · Drag to another item to reorder'
                                        }
                                        draggable
                                        onDragStart={(e) => {
                                            e.dataTransfer.setData(
                                                'text/plain',
                                                String(idx),
                                            );
                                        }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            const rect =
                                                e.currentTarget.getBoundingClientRect();
                                            const position =
                                                e.clientY - rect.top <
                                                rect.height / 2
                                                    ? 'before'
                                                    : 'after';
                                            setDragOverLegend((prev) =>
                                                prev &&
                                                prev.idx === idx &&
                                                prev.position === position
                                                    ? prev
                                                    : { idx, position },
                                            );
                                        }}
                                        onDragLeave={() => {
                                            setDragOverLegend((prev) =>
                                                prev && prev.idx === idx
                                                    ? null
                                                    : prev,
                                            );
                                        }}
                                        onDragEnd={() =>
                                            setDragOverLegend(null)
                                        }
                                        onDrop={(e) => {
                                            setDragOverLegend(null);
                                            // ファイルなら、.app のドロップ処理が読み込む
                                            const fromIdx =
                                                draggedTraceIndex(e);
                                            if (fromIdx === null) return;
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (fromIdx === idx) return;
                                            const rect =
                                                e.currentTarget.getBoundingClientRect();
                                            const position =
                                                e.clientY - rect.top <
                                                rect.height / 2
                                                    ? 'before'
                                                    : 'after';
                                            reorderLegendItem(
                                                fromIdx,
                                                idx,
                                                position,
                                            );
                                        }}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={visibility[idx] !== false}
                                            onChange={() =>
                                                chooseVisibility([idx])
                                            }
                                        />
                                        <button
                                            type="button"
                                            className="unload-btn"
                                            title="Unload"
                                            onClick={() =>
                                                unloadIndices(
                                                    [idx],
                                                    traces[idx]?.name ||
                                                        filesInfo[idx],
                                                )
                                            }
                                        >
                                            <UnloadIcon />
                                        </button>
                                        {/* biome-ignore lint/a11y/useKeyWithClickEvents: 色見本のクリック／ダブルクリック専用。button 化は既存のサイズ・枠線指定が崩れるため別途対応 */}
                                        {/* biome-ignore lint/a11y/noStaticElementInteractions: 同上 */}
                                        <div
                                            className="color-box"
                                            style={{
                                                backgroundColor:
                                                    trace.line.color,
                                            }}
                                            onClick={() =>
                                                handleColorClick(idx)
                                            }
                                            onDoubleClick={() =>
                                                handleColorDoubleClick(idx)
                                            }
                                            title="Click: next color · Double-click: custom color"
                                        />
                                        <EditableName
                                            name={trace.name || filesInfo[idx]}
                                            title={`Double-click to rename\nFile: ${filesInfo[idx]}`}
                                            onRename={(name) =>
                                                renameSpectrum(idx, name)
                                            }
                                        />
                                    </div>
                                );
                            };
                            // ファイル単位のグループヘッダ
                            const renderGroupHeader = (group, expanded) => {
                                const memberIndices = group.members;
                                const visCount = memberIndices.filter(
                                    (i) => visibility[i] !== false,
                                ).length;
                                const allVisible =
                                    visCount === memberIndices.length;
                                const noneVisible = visCount === 0;
                                const indeterminate =
                                    !allVisible && !noneVisible;
                                return (
                                    // biome-ignore lint/a11y/noStaticElementInteractions: 内部に input / button を含むコンテナ。button 化すると対話要素の入れ子になり不正なため role は付けない
                                    // biome-ignore lint/a11y/useKeyWithClickEvents: 同上
                                    <div
                                        key={`group-${group.fname}`}
                                        className="legend-item legend-group-header"
                                        onClick={(e) => {
                                            // フォーム要素のクリックでは展開トグルしない
                                            const tag = e.target.tagName;
                                            if (
                                                tag === 'INPUT' ||
                                                tag === 'BUTTON' ||
                                                tag === 'svg' ||
                                                tag === 'path'
                                            )
                                                return;
                                            toggleFileExpanded(group.fname);
                                        }}
                                        title={
                                            expanded
                                                ? 'Click to collapse'
                                                : 'Click to expand'
                                        }
                                    >
                                        <span className="disclosure-icon">
                                            {expanded ? '▼' : '▶'}
                                        </span>
                                        <input
                                            type="checkbox"
                                            checked={allVisible}
                                            ref={(el) => {
                                                if (el)
                                                    el.indeterminate =
                                                        indeterminate;
                                            }}
                                            onChange={() =>
                                                chooseVisibility(
                                                    memberIndices,
                                                    !allVisible,
                                                )
                                            }
                                            onClick={(e) => e.stopPropagation()}
                                        />
                                        <button
                                            type="button"
                                            className="unload-btn"
                                            title={`Unload all ${memberIndices.length} traces in this file`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                unloadIndices(
                                                    memberIndices,
                                                    group.fname,
                                                );
                                            }}
                                        >
                                            <UnloadIcon />
                                        </button>
                                        <div className="filename">
                                            {group.fname}
                                            <span className="count-badge">
                                                {' '}
                                                ({memberIndices.length})
                                            </span>
                                        </div>
                                    </div>
                                );
                            };
                            // レンダ: グループ size===1 は flat、>1 は親行 +（展開時）子行
                            const rows = [];
                            for (const g of legendFiles) {
                                if (g.members.length === 1) {
                                    rows.push(renderItem(g.members[0], false));
                                } else {
                                    const expanded = expandedFiles.has(g.fname);
                                    rows.push(renderGroupHeader(g, expanded));
                                    if (expanded)
                                        for (const m of g.members)
                                            rows.push(renderItem(m, true));
                                }
                            }
                            return rows;
                        })()}
                    </div>
                </div>
                <div className="viewer-column">
                    <div className="viewer">
                        <div className="plot-wrap">
                            <Plot
                                ref={plotRef}
                                data={plotData}
                                layout={layout}
                                config={config}
                                onRelayout={onRelayout}
                                style={{ width: '100%', height: '100%' }}
                                useResizeHandler
                            />
                        </div>
                        <div className="crosshair-overlay">
                            {cross.x != null && cross.y != null && (
                                <div className="crosshair-layer">
                                    <div
                                        className="cross-vert"
                                        style={{ left: cross.x }}
                                    />
                                    <div
                                        className="cross-hori"
                                        style={{ top: cross.y }}
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                    {showMeasure && (
                        <MeasurePanel
                            key={presetSelected}
                            spectra={measuredSpectra}
                            preset={presetSelected}
                            unit={unitOf(xLabel).trim()}
                            cursorX={dataCoord.x}
                            onContinua={setContinua}
                            onNotice={(type, message) =>
                                setNotice({ type, message, id: Date.now() })
                            }
                        />
                    )}
                </div>
            </div>
            {showHeaderDialog && (
                <HeaderSelectDialog
                    candidates={headerCandidates}
                    onSelect={selectHeader}
                    onCancel={() => {
                        // Cancel でも「見た」扱いとし、次回以降問合せしない
                        setSeenHeaders((prev) => {
                            const added = headerCandidates.filter(
                                (h) =>
                                    !prev.some(
                                        (s) =>
                                            s.xLabel === h.xLabel &&
                                            s.yLabel === h.yLabel,
                                    ),
                            );
                            return added.length ? [...prev, ...added] : prev;
                        });
                        setShowHeaderDialog(false);
                        setHeaderCandidates([]);
                    }}
                />
            )}
            {showLabelDialog && (
                <LabelSettingDialog
                    currentX={xLabel}
                    currentY={yLabel}
                    onApplyPreset={applyLabelPreset}
                    onApplyCustom={applyCustomLabels}
                    onCancel={() => setShowLabelDialog(false)}
                />
            )}
            {showPresetDialog && (
                <InitialPresetDialog onSelect={handleInitialPreset} />
            )}
            {confirmState && (
                <ConfirmDialog
                    title={confirmState.title}
                    body={confirmState.body}
                    confirmLabel={confirmState.confirmLabel}
                    cancelLabel={confirmState.cancelLabel}
                    danger={confirmState.danger}
                    onConfirm={() => {
                        const fn = confirmState.onConfirm;
                        closeConfirm();
                        fn();
                    }}
                    onCancel={() => {
                        const fn = confirmState.onDismiss;
                        closeConfirm();
                        if (fn) fn();
                    }}
                />
            )}
            {showExportDialog && (
                <ExportDialog
                    onExport={exportFigure}
                    onClose={() => setShowExportDialog(false)}
                />
            )}
            {showNormalizationDialog && (
                <NormalizationDialog
                    mode={normalizationMode}
                    wavelength={normalizationWavelength}
                    maxScope={normalizationMaxScope}
                    xLabel={xLabel}
                    onApply={({ mode, wavelength, maxScope }) => {
                        setNormalizationMode(mode);
                        if (
                            mode === 'wavelength' &&
                            Number.isFinite(wavelength)
                        ) {
                            setNormalizationWavelength(wavelength);
                        }
                        if ((mode === 'max' || mode === 'minmax') && maxScope) {
                            setNormalizationMaxScope(maxScope);
                        }
                        setShowNormalizationDialog(false);
                        // 範囲外により規格化できなかった可視トレース数を集計して警告
                        if (
                            mode === 'wavelength' &&
                            Number.isFinite(wavelength)
                        ) {
                            const skipped = [];
                            for (let i = 0; i < traces.length; i++) {
                                if (visibility[i] === false) continue;
                                if (traceGroupIds[i] !== activeGroupId)
                                    continue;
                                const v = findYatX(
                                    traces[i].x,
                                    traces[i].y,
                                    wavelength,
                                );
                                if (
                                    v === null ||
                                    !Number.isFinite(v) ||
                                    v === 0
                                )
                                    skipped.push(filesInfo[i]);
                            }
                            if (skipped.length > 0) {
                                setNotice({
                                    type: 'warning',
                                    message: notNormalizedMessage(
                                        skipped,
                                        wavelength,
                                    ),
                                    id: Date.now(),
                                });
                            }
                        } else if (
                            (mode === 'max' || mode === 'minmax') &&
                            maxScope === 'view' &&
                            xRange
                        ) {
                            const normalizer =
                                mode === 'minmax'
                                    ? scaleToUnitInRange
                                    : normalizeByMaxInRange;
                            const skipped = [];
                            for (let i = 0; i < traces.length; i++) {
                                if (visibility[i] === false) continue;
                                if (traceGroupIds[i] !== activeGroupId)
                                    continue;
                                const ny = normalizer(
                                    traces[i].x,
                                    traces[i].y,
                                    xRange,
                                );
                                if (!ny) skipped.push(filesInfo[i]);
                            }
                            if (skipped.length > 0) {
                                const msg =
                                    skipped.length === 1
                                        ? `1 spectrum was not normalized because no data falls within the current view range: ${skipped[0]}`
                                        : `${skipped.length} spectra were not normalized because no data falls within the current view range.`;
                                setNotice({
                                    type: 'warning',
                                    message: msg,
                                    id: Date.now(),
                                });
                            }
                        }
                        if (stackEnabled) {
                            // 段の数だけ縦に伸びるので、1 本分の範囲では上の段が切れる
                            setYRange(null);
                        } else if (mode === 'minmax') {
                            setYRange([0, 1]);
                        } else if (mode === 'max') {
                            // 可視トレース×現在の X 範囲で規格化後の min/max を求め Y 軸にフィット
                            const scope = maxScope === 'view' ? xRange : null;
                            let mn = Infinity,
                                mx = -Infinity;
                            for (let i = 0; i < traces.length; i++) {
                                if (visibility[i] === false) continue;
                                if (traceGroupIds[i] !== activeGroupId)
                                    continue;
                                const t = traces[i];
                                const ny = normalizeByMaxInRange(
                                    t.x,
                                    t.y,
                                    scope,
                                );
                                if (!ny) continue;
                                for (let j = 0; j < t.x.length; j++) {
                                    const x = t.x[j],
                                        y = ny[j];
                                    if (
                                        !Number.isFinite(x) ||
                                        !Number.isFinite(y)
                                    )
                                        continue;
                                    if (
                                        xRange &&
                                        (x < xRange[0] || x > xRange[1])
                                    )
                                        continue;
                                    if (y < mn) mn = y;
                                    if (y > mx) mx = y;
                                }
                            }
                            if (Number.isFinite(mn) && Number.isFinite(mx)) {
                                const span = mx - mn;
                                const pad = span > 0 ? span * 0.05 : 1e-6;
                                setYRange([mn - pad, mx + pad]);
                            } else {
                                setYRange(null);
                            }
                        } else {
                            setYRange(null);
                        }
                    }}
                    onCancel={() => setShowNormalizationDialog(false)}
                />
            )}
            {showUpdateDialog && (
                <UpdateDialog
                    status={updateStatus}
                    info={updateInfo}
                    progress={downloadProgress}
                    errorMessage={updateError}
                    platform={platform}
                    onDownload={handleDownloadUpdate}
                    onQuit={() => window.electronAPI.quitApp?.()}
                    onOpenBrowser={() => {
                        if (updateInfo?.releaseUrl)
                            window.electronAPI.openExternal(
                                updateInfo.releaseUrl,
                            );
                    }}
                    onClose={() => setShowUpdateDialog(false)}
                />
            )}

            {unitDialogVisible && (
                <BulkUnitDialog
                    files={unitQueryFiles}
                    selections={unitSelections}
                    onChangeSelection={(idx, unit) => {
                        setUnitSelections((prev) => {
                            const next = [...prev];
                            next[idx] = unit;
                            return next;
                        });
                    }}
                    onApply={() => {
                        parseAndAddFiles(
                            [...unitQueryFiles, ...immediateReflectanceFiles],
                            unitSelections,
                        );
                        setUnitDialogVisible(false);
                        setImmediateReflectanceFiles([]);
                        setUnitQueryFiles([]);
                        setUnitSelections([]);
                    }}
                />
            )}
            {groupContextMenu.visible && (
                <div
                    className="context-menu"
                    style={{
                        top: groupContextMenu.y,
                        left: groupContextMenu.x,
                    }}
                >
                    <div className="context-menu-title">Group Menu</div>
                    <GroupRename
                        key={groupContextMenu.groupId}
                        name={
                            groups.find(
                                (g) => g.id === groupContextMenu.groupId,
                            )?.name ?? ''
                        }
                        onRename={(name) => {
                            const id = groupContextMenu.groupId;
                            setGroups((prev) =>
                                prev.map((g) =>
                                    g.id === id ? { ...g, name } : g,
                                ),
                            );
                            setGroupContextMenu({
                                visible: false,
                                x: 0,
                                y: 0,
                                groupId: null,
                            });
                        }}
                    />
                    <div className="context-menu-actions">
                        <button
                            type="button"
                            onClick={() => {
                                const id = groupContextMenu.groupId;
                                const gObj = groups.find((g) => g.id === id);
                                setGroupContextMenu({
                                    visible: false,
                                    x: 0,
                                    y: 0,
                                    groupId: null,
                                });
                                if (!gObj) return;
                                const n = traceGroupIds.filter(
                                    (gid) => gid === id,
                                ).length;
                                const body =
                                    n > 0
                                        ? `This group and its ${n} loaded ${n === 1 ? 'spectrum' : 'spectra'} will be unloaded from the viewer.\nSpectra also shown in other groups will remain.`
                                        : 'This group will be removed.';
                                requestConfirm({
                                    title: `Close group "${gObj.name}"?`,
                                    body,
                                    confirmLabel: 'Close',
                                    danger: true,
                                    onConfirm: () => {
                                        setEntries((prev) =>
                                            prev.filter(
                                                (en) => en.groupId !== id,
                                            ),
                                        );
                                        setGroups((prev) => {
                                            const remaining = prev.filter(
                                                (g) => g.id !== id,
                                            );
                                            if (activeGroupId === id) {
                                                setActiveGroupId(
                                                    remaining.length
                                                        ? remaining[0].id
                                                        : null,
                                                );
                                            }
                                            return remaining;
                                        });
                                    },
                                });
                            }}
                        >
                            Close Group
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
