/**
 * Compaction 合并 — 步骤生成器
 *
 * 动画展示 HBase Store 的 Compaction 机制：
 * Minor Compaction 选取少量小 HFile 合并，清理部分墓碑；
 * Major Compaction 合并所有文件，清除全部墓碑与过期版本，开销大；
 * 合并后文件数减少，降低读放大。
 */
import type { Step, VisualElement, VariableState } from '../types'

/** Compaction 伪代码 */
export const TEMPLATE_CODE = `// HBase Compaction：合并小 HFile
public void compact(Store store) {
    // 1. 选取待合并文件
    List<HFile> files = selectMinorCompaction(store.getFiles());
    boolean isMajor = store.needMajorCompaction();
    if (isMajor) {
        files = store.getFiles();      // major：合并全部
    }
    // 2. 合并：读取 + 清理墓碑 + 写新 HFile
    HFile merged = compact(files);
    // major 会清空所有墓碑与过期版本
    int tombstones = cleanTombstones(merged, isMajor);
    // 3. 替换：删除旧文件，写入新文件
    store.replace(files, merged);
}`

// 画布布局常量
const LAYOUT = {
  store: { x: 60, y: 30, w: 880, h: 110, label: 'Store (Region)' },
  f1: { x: 80, y: 60, w: 100, h: 50, label: 'HFile-1' },
  f2: { x: 200, y: 60, w: 100, h: 50, label: 'HFile-2' },
  f3: { x: 320, y: 60, w: 100, h: 50, label: 'HFile-3' },
  f4: { x: 440, y: 60, w: 100, h: 50, label: 'HFile-4' },
  f5: { x: 560, y: 60, w: 100, h: 50, label: 'HFile-5' },
  f6: { x: 680, y: 60, w: 100, h: 50, label: 'HFile-6' },
  f7: { x: 800, y: 60, w: 100, h: 50, label: 'HFile-7' },
  compactor: { x: 300, y: 180, w: 400, h: 70, label: 'Compactor' },
  merged: { x: 400, y: 320, w: 200, h: 70, label: 'HFile (merged)' },
  hdfs: { x: 720, y: 320, w: 140, h: 70, label: 'HDFS' },
}

function makeElements(highlight?: string, extra?: Record<string, string>): VisualElement[] {
  const mk = (
    key: keyof typeof LAYOUT,
    type: string,
    state: string
  ): VisualElement => {
    const l = LAYOUT[key]
    return {
      id: key,
      type,
      label: l.label,
      x: l.x,
      y: l.y,
      width: l.w,
      height: l.h,
      state: key === highlight ? 'active' : (extra?.[key] ?? state),
    }
  }
  return [
    mk('store', 'store', 'idle'),
    mk('f1', 'hfile', 'idle'),
    mk('f2', 'hfile', 'idle'),
    mk('f3', 'hfile', 'idle'),
    mk('f4', 'hfile', 'idle'),
    mk('f5', 'hfile', 'idle'),
    mk('f6', 'hfile', 'idle'),
    mk('f7', 'hfile', 'idle'),
    mk('compactor', 'compactor', 'idle'),
    mk('merged', 'hfile', 'idle'),
    mk('hdfs', 'hdfs', 'idle'),
  ]
}

export function generateSteps(): Step[] {
  const steps: Step[] = []
  let idx = 0

  const push = (
    desc: string,
    line: number,
    vars: VariableState[],
    elements: VisualElement[],
    arrows: { from: string; to: string; label?: string }[] = [],
    actionLabel?: string,
    statusText?: string
  ) => {
    steps.push({
      index: idx++,
      description: desc,
      currentLine: line,
      variables: vars,
      elements,
      connections: arrows.map((a, i) => ({
        id: `arrow-${i}`,
        fromId: a.from,
        toId: a.to,
        kind: 'arrow' as const,
        label: a.label,
      })),
      annotations: [],
      actionLabel,
      statusText: statusText ?? desc,
    })
  }

  // 步骤 0：初始状态
  push(
    'Store 中累积 7 个 HFile，读放大严重（每次读需扫描多个文件），触发 Compaction',
    0,
    [{ name: 'fileCount', value: '7', line: 0, type: 'int' }],
    makeElements(),
    [{ from: 'store', to: 'f1', label: 'small files' }],
    'INIT',
    '7 个 HFile，读放大'
  )

  // 步骤 1：选取策略
  push(
    'Compaction 选取策略：按文件大小和年龄选 N 个相邻小文件（默认 ExploringCompaction）',
    4,
    [
      { name: 'type', value: "'MINOR'", line: 4, type: 'CompactionType' },
      { name: 'selected', value: '[f1,f2,f3,f4]', line: 4 },
    ],
    makeElements('compactor', {
      f1: 'active', f2: 'active', f3: 'active', f4: 'active',
    }),
    [
      { from: 'store', to: 'compactor', label: '1.select' },
      { from: 'compactor', to: 'f1', label: '选 4 个小文件' },
    ],
    'SELECT',
    'Minor 选取 4 个文件'
  )

  // 步骤 2：Minor 合并
  push(
    'Minor Compaction：读取 4 个文件并合并，清理部分墓碑，写入 1 个新 HFile',
    6,
    [
      { name: 'files', value: '[f1,f2,f3,f4]', line: 6, type: 'List<HFile>' },
      { name: 'merged', value: 'HFile-new', line: 6 },
    ],
    makeElements('compactor', {
      f1: 'writing', f2: 'writing', f3: 'writing', f4: 'writing',
    }),
    [{ from: 'compactor', to: 'merged', label: '2.compact' }],
    'MINOR',
    'Minor Compaction'
  )

  // 步骤 3：替换旧文件
  push(
    '替换：删除被合并的旧文件，写入新 HFile，文件数 7→4（一次 Minor 合并 4 个）',
    11,
    [
      { name: 'fileCount', value: '7→4', line: 11, type: 'int' },
      { name: 'tombstonesRemoved', value: '5 (部分)', line: 10 },
    ],
    makeElements('merged', {
      f1: 'deleted', f2: 'deleted', f3: 'deleted', f4: 'deleted',
    }),
    [
      { from: 'merged', to: 'store', label: '3.replace' },
      { from: 'merged', to: 'hdfs', label: '写入 HDFS' },
    ],
    'REPLACE',
    '替换文件 7→4'
  )

  // 步骤 4：触发 Major
  push(
    '达到 Major Compaction 触发周期（默认 7 天）或手动触发，合并 Store 全部文件',
    5,
    [
      { name: 'type', value: "'MAJOR'", line: 5, type: 'CompactionType' },
      { name: 'isMajor', value: 'true', line: 5 },
    ],
    makeElements('compactor', {
      f5: 'active', f6: 'active', f7: 'active', merged: 'active',
    }),
    [{ from: 'store', to: 'compactor', label: '4.major: 全部' }],
    'MAJOR',
    '触发 Major Compaction'
  )

  // 步骤 5：Major 合并清墓碑
  push(
    'Major Compaction：合并全部文件，清空所有墓碑与过期版本（TTL/版本数超限）',
    8,
    [
      { name: 'files', value: 'all files', line: 6, type: 'List<HFile>' },
      { name: 'tombstones', value: '12 (全部)', line: 8 },
    ],
    makeElements('compactor', {
      f5: 'writing', f6: 'writing', f7: 'writing', merged: 'writing',
    }),
    [{ from: 'compactor', to: 'merged', label: 'cleanTombstones' }],
    'CLEAN',
    '清空所有墓碑'
  )

  // 步骤 6：Major 完成替换
  push(
    'Major 完成：旧文件全部删除，只剩 1 个大 HFile，读放大最低',
    11,
    [
      { name: 'fileCount', value: '7→1', line: 11, type: 'int' },
      { name: 'tombstonesRemoved', value: '12', line: 8 },
    ],
    makeElements('merged', {
      f5: 'deleted', f6: 'deleted', f7: 'deleted', f1: 'deleted',
      f2: 'deleted', f3: 'deleted', f4: 'deleted',
    }),
    [
      { from: 'merged', to: 'store', label: 'replace all' },
      { from: 'merged', to: 'hdfs', label: '落盘' },
    ],
    'DONE',
    '7→1，读放大最低'
  )

  // 步骤 7：代价对比
  push(
    '代价对比：Minor IO 放大低、轻量频繁；Major 一次性重写全量数据，IO 放大高',
    6,
    [
      { name: 'ioAmplification', value: "minor=low / major=high", line: 6, type: 'IO' },
      { name: 'type', value: "'MINOR' (推荐频繁)", line: 4 },
    ],
    makeElements('hdfs'),
    [],
    'STATS',
    '代价对比'
  )

  return steps
}
