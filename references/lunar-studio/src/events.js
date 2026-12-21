// 统一事件入口：所有建筑 / 人物 / 讨论状态变化都必须以事件形式进入场景。
// 该模块不执行任何字符串代码，只做纯数据校验与分发，便于未来用 HTTP/WebSocket 适配器
// 把 AgentDock 的输出接到 dispatchSceneEvent()。

export const EVENT_TYPES = [
  'character.join',
  'character.move',
  'character.speak',
  'character.gesture',
  'discussion.keyword_added',
  'architecture.update',
  'camera.focus',
];

const CHARACTER_IDS = ['student_01', 'student_02', 'academician_01', 'academician_02'];
const GESTURES = ['idle', 'walk', 'nod', 'wave', 'speak', 'point', 'look'];
const CAMERA_TARGETS = ['building', 'table', 'roof', 'partition', 'overview'];

const MAX_TEXT = 120;

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** 事件 Schema（同时作为文档使用；README 中有一份等价表格） */
export const EVENT_SCHEMA = {
  'character.join': {
    required: { characterId: 'characterId' },
    optional: { name: 'string', duration: 'number', position: 'vec2' },
  },
  'character.move': {
    required: { id: 'characterId', to: 'vec2' },
    optional: { duration: 'number' },
  },
  'character.speak': {
    required: { id: 'characterId', text: 'string' },
    optional: { duration: 'number', target: 'characterId', pointArm: 'boolean' },
  },
  'character.gesture': {
    required: { id: 'characterId', gesture: 'gesture' },
    optional: { target: 'string' },
  },
  'discussion.keyword_added': {
    required: { keyword: 'string' },
    optional: { source: 'string' },
  },
  'architecture.update': {
    required: { component: 'component', property: 'property', value: 'number' },
    optional: { duration: 'number' },
  },
  'camera.focus': {
    required: {},
    optional: { target: 'cameraTarget', duration: 'number' },
  },
};

/**
 * 创建事件总线。handlers 中每个处理器形如 (payload, event) => void | Promise<void>
 */
export function createEventBus({ architectureState, handlers = {}, onReject = null }) {
  const listeners = new Map();
  const history = [];

  function on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type)?.delete(fn);
  }

  function validate(event) {
    if (!isPlainObject(event)) return '事件必须是对象';
    const { type, payload } = event;
    if (typeof type !== 'string') return '缺少事件类型 type';
    if (!EVENT_TYPES.includes(type)) return `未注册的事件类型: ${type}`;
    if (!isPlainObject(payload)) return '缺少 payload 对象';

    const schema = EVENT_SCHEMA[type];
    // dome_glass（mode 型）与 smart_glass（tint 型）跳过数值型必填检查，在后面对照检查
    const isGlassEvent =
      type === 'architecture.update' && (payload.component === 'dome_glass' || payload.component === 'smart_glass');
    if (!isGlassEvent) {
      for (const key of Object.keys(schema.required)) {
        if (!(key in payload)) return `payload 缺少字段 ${key}`;
      }
    } else if (payload.component === 'dome_glass' && (!('component' in payload) || !('mode' in payload))) {
      return 'dome_glass 事件缺少 component / mode';
    }

    if (type === 'architecture.update') {
      const { component, property, value, duration, mode } = payload;
      if (typeof component !== 'string') return 'component 必须是字符串';

      // 智能玻璃：mode 型事件（dome_glass）
      if (component === 'dome_glass') {
        if (mode !== 'normal' && mode !== 'shade') {
          return 'dome_glass 需要 mode: "normal" | "shade"';
        }
        if (duration !== undefined && (!finiteNumber(duration) || duration < 0 || duration > 10)) {
          return 'duration 必须在 0–10 秒之间';
        }
        return null;
      }

      // 智能玻璃：tint 型事件（smart_glass，与演示脚本中的事件示意一致）
      if (component === 'smart_glass') {
        if (property !== 'tint') return 'smart_glass 需要 property: "tint"';
        if (value !== 'amber' && value !== 'clear') {
          return 'smart_glass tint 只支持 "amber" | "clear"';
        }
        if (duration !== undefined && (!finiteNumber(duration) || duration < 0 || duration > 10)) {
          return 'duration 必须在 0–10 秒之间';
        }
        return null;
      }

      // 数值型事件（roof / structural_columns / discussion_area / vegetation）
      if (typeof property !== 'string') {
        return 'property 必须是字符串';
      }
      if (!architectureState.has(component, property)) {
        return `构件或参数不在白名单内: ${component}.${property}`;
      }
      if (!finiteNumber(value)) return 'value 必须是有限数字';
      const def = architectureState.definition(component, property);
      if (value < def.min || value > def.max) {
        return `${component}.${property} 超出允许范围 [${def.min}, ${def.max}]${def.unit}`;
      }
      if (duration !== undefined && (!finiteNumber(duration) || duration < 0 || duration > 10)) {
        return 'duration 必须在 0–10 秒之间';
      }
    }

    if (type === 'character.join') {
      // P3：接入事件以 characterId 标识（桌面机器人作为事件来源）
      // 25s 同步版需要 6.4s 长淡入，上限放宽到 10s
      const cid = payload.characterId ?? payload.id;
      if (!CHARACTER_IDS.includes(cid)) return `未知角色 id: ${cid}`;
      if (
        payload.duration !== undefined &&
        (!finiteNumber(payload.duration) || payload.duration < 0.05 || payload.duration > 10)
      ) {
        return 'duration 必须在 0.05–10 秒之间';
      }
    }
    if (type === 'character.move' || type === 'character.speak' || type === 'character.gesture') {
      if (!CHARACTER_IDS.includes(payload.id)) return `未知角色 id: ${payload.id}`;
    }
    if (type === 'character.speak') {
      if (typeof payload.text !== 'string' || !payload.text.trim()) return 'text 不能为空';
      if (payload.text.length > MAX_TEXT) return `text 超过 ${MAX_TEXT} 字`;
    }
    if (type === 'character.gesture' && !GESTURES.includes(payload.gesture)) {
      return `未知动作: ${payload.gesture}`;
    }
    if (type === 'character.gesture' && payload.target !== undefined && payload.target !== null) {
      if (!CHARACTER_IDS.includes(payload.target) && typeof payload.target !== 'string') {
        return `未知目标: ${payload.target}`;
      }
    }
    if (type === 'character.move') {
      const to = payload.to;
      if (!isPlainObject(to) || !finiteNumber(to.x) || !finiteNumber(to.z)) {
        return 'to 必须是 { x, z } 数值对象';
      }
      if (Math.abs(to.x) > 22 || Math.abs(to.z) > 22) return '目标点超出场地范围';
    }
    if (type === 'discussion.keyword_added') {
      if (typeof payload.keyword !== 'string' || !payload.keyword.trim()) return 'keyword 不能为空';
      if (payload.keyword.length > 24) return 'keyword 过长';
    }
    if (type === 'camera.focus' && payload.target !== undefined && !CAMERA_TARGETS.includes(payload.target)) {
      return `未知机位目标: ${payload.target}`;
    }
    return null;
  }

  /**
   * 统一事件入口。
   * @returns {{ok: boolean, event?: object, error?: string}}
   */
  function dispatchSceneEvent(event) {
    const error = validate(event);
    if (error) {
      const rejected = { ...event, error, at: performance.now() };
      history.push({ ...rejected, ok: false });
      onReject?.(error, event);
      return { ok: false, error };
    }

    const stamped = {
      type: event.type,
      source: typeof event.source === 'string' ? event.source : 'timeline',
      payload: { ...event.payload },
      at: performance.now(),
    };
    history.push({ ...stamped, ok: true });
    if (history.length > 200) history.shift();

    const specific = listeners.get(stamped.type);
    if (specific) for (const fn of specific) fn(stamped.payload, stamped);
    const all = listeners.get('*');
    if (all) for (const fn of all) fn(stamped.payload, stamped);

    const handler = handlers[stamped.type];
    if (handler) handler(stamped.payload, stamped);

    return { ok: true, event: stamped };
  }

  return {
    dispatchSceneEvent,
    on,
    validate,
    getHistory: () => history.slice(),
    getLastError: () => [...history].reverse().find((h) => !h.ok)?.error ?? null,
  };
}
