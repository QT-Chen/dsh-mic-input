/*!
 * dsh-mic-input — client half (browser).
 * Microphone voice input for the DSH Web UI using the browser's built-in
 * Web Speech API (Chrome = Google speech, Edge = Microsoft Azure speech).
 * Zero server, zero API keys, zero model downloads.
 *
 * The module is loaded by the DSH client module loader; `react` is provided
 * by the shell's module map.
 */
window.__ModuleLoader__.load({
  id: "dsh-mic-input",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");

    // Package-owned stylesheet insertion (bundle equivalent of the dynamic
    // runner's `styles` closure symbol): creates a <style> element and
    // returns a disposer that removes it again.
    function insertStyles(css) {
      if (typeof document === "undefined") return () => {};
      const el = document.createElement("style");
      el.setAttribute("data-dsh-mic-input", "");
      el.textContent = css;
      document.head.appendChild(el);
      return () => {
        if (el.parentNode) el.parentNode.removeChild(el);
      };
    }

    function apply(ctx) {

    const slots = ctx.get('slots')
    if (slots === undefined) return

    const isZh = () => typeof navigator !== 'undefined' && navigator.language && String(navigator.language).toLowerCase().indexOf('zh') === 0

    // 页面生命周期内的内存设置，由按钮与设置行共享。
    let settings = { lang: 'auto', autoSend: false, punct: 'smart' }
    const listeners = new Set()
    const subscribe = (fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }
    const getSnapshot = () => settings
    const setSetting = (patch) => { settings = Object.assign({}, settings, patch); listeners.forEach((fn) => fn()) }

    // 标点后处理：smart = 自动补全句末标点；keep = 保留引擎原样；none = 去掉标点。
    function applyPunct(text, mode) {
      let t = (text || '').trim()
      if (!t) return t
      if (mode === 'none') {
        return t.replace(/[，。！？、；：\u201c\u201d\u2018\u2019\uff08\uff09\u300a\u300b\u3008\u3009\u3010\u3011\u2026\u00b7,\.!?;:'"()\[\]\u4e00\uff0c]/g, '')
          .replace(/\s+/g, ' ').trim()
      }
      if (mode === 'smart') {
        // 去掉句尾的悬空逗号/空格
        t = t.replace(/[，,]+\s*$/, '').trim()
        if (/[\u4e00-\u9fff]/.test(t)) {
          if (/[。！？…]$/.test(t)) return t
          if (/[吗呢]$/.test(t)) return t + '？'
          if (/[吧啊呀哦嘛啦哇哈]$/.test(t)) return t + '！'
          return t + '。'
        }
        if (/[.!?]$/.test(t)) return t
        return t + '.'
      }
      return t
    }

    ctx.effect(() => insertStyles(`
      .dshmic-btn {
        display: inline-flex; align-items: center; justify-content: center;
        width: 30px; height: 30px; padding: 0; flex: none;
        border: 1px solid transparent; border-radius: 8px;
        background: transparent; color: var(--dsw-alias-label-secondary);
        cursor: pointer; transition: background .15s ease, color .15s ease, border-color .15s ease;
      }
      .dshmic-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .dshmic-btn[data-listening='true'] {
        color: var(--dsw-alias-state-error-primary);
        border-color: var(--dsw-alias-state-error-primary);
        animation: dshmic-pulse 1.2s ease-in-out infinite;
      }
      .dshmic-btn[data-error='true'] { color: var(--dsw-alias-state-warn-primary); }
      @keyframes dshmic-pulse {
        0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, transparent); }
        50% { box-shadow: 0 0 0 6px transparent; }
      }
      .dshmic-row {
        display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
        padding: 16px 0; border-bottom: 1px solid var(--dsw-alias-border-l2);
      }
      .dshmic-rowText { display: flex; flex-direction: column; flex: 1; gap: 4px; min-width: 0; }
      .dshmic-title { color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 400; line-height: 22px; }
      .dshmic-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
      .dshmic-control {
        display: inline-flex; align-items: center; gap: 8px;
        color: var(--dsw-alias-label-primary); font-size: 13px; cursor: pointer;
      }
      .dshmic-control select {
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
        padding: 5px 8px; font: inherit; cursor: pointer;
      }
    `), 'mic-input: styles')

    function resolveLang() {
      if (settings.lang !== 'auto') return settings.lang
      return isZh() ? 'zh-CN' : 'en-US'
    }

    function MicButton(props) {
      const cfg = React.useSyncExternalStore(subscribe, getSnapshot)
      const zh = isZh()
      // 每次渲染刷新，处理器永远读到最新的草稿/动作，避免闭包过期。
      const liveRef = React.useRef({ input: props.input, inputActions: props.inputActions, autoSend: cfg.autoSend, punct: cfg.punct })
      liveRef.current = { input: props.input, inputActions: props.inputActions, autoSend: cfg.autoSend, punct: cfg.punct }
      // 一次听写会话的共享状态（自动续听时跨 recognition 实例保持）。
      const stRef = React.useRef({ base: '', finalText: '', interim: '', deadText: '', manualStop: true, destroyed: false, committed: false, silentEnds: 0 })
      const recRef = React.useRef(null)
      const [phase, setPhase] = React.useState('idle')
      const [hint, setHint] = React.useState('')

      const writeDraft = React.useCallback((text) => {
        const live = liveRef.current
        if (live.inputActions && typeof live.inputActions.setDraft === 'function') live.inputActions.setDraft(text)
      }, [])

      const doSubmit = React.useCallback(() => {
        const live = liveRef.current
        if (live.inputActions && typeof live.inputActions.submit === 'function') live.inputActions.submit()
      }, [])

      // 草稿被外部改动（发送清空 / 编辑）时，重置听写状态以跟随草稿。
      const reconcileOwnership = React.useCallback(() => {
        const s = stRef.current
        const live = liveRef.current
        const currentDraft = (live.input && live.input.draft) || ''
        const owned = (s.base.trim() ? s.base.trim() + ' ' : '') + (s.finalText + s.interim).trim()
        if (!owned || currentDraft === owned) return
        if (!currentDraft) {
          // 发送/删除：已消费文本记为 deadText 以抑制引擎回显。
          s.deadText = owned
          s.base = ''
          s.finalText = ''
          s.interim = ''
          return
        }
        // 外部编辑：以当前草稿为新 base 继续听写。
        s.base = currentDraft
        s.finalText = ''
        s.interim = ''
      }, [])

      // 只在一次会话里提交一次：始终基于会话开头的 base 草稿重建文字，绝不叠加当前草稿 → 不重复。
      const commit = React.useCallback(() => {
        const s = stRef.current
        if (s.committed) return
        s.committed = true
        // 提交前先对账：若草稿已被外部清空（发送），丢弃陈旧累积，避免回填。
        reconcileOwnership()
        const t = applyPunct(s.finalText, liveRef.current.punct).trim()
        if (t) {
          const text = s.base.trim() ? s.base.trim() + ' ' + t : t
          writeDraft(text)
          if (liveRef.current.autoSend) doSubmit()
        }
        setPhase('idle')
        setHint('')
      }, [writeDraft, doSubmit, reconcileOwnership])

      // 启动/续听一次 recognition（自动续听共用同一个会话状态）。
      const startRecognition = React.useCallback(() => {
        const s = stRef.current
        if (s.destroyed || s.manualStop) return
        const SR = (typeof window !== 'undefined') && (window.SpeechRecognition || window.webkitSpeechRecognition)
        if (!SR) { setPhase('unsupported'); return }
        let rec
        try { rec = new SR() } catch (e) { setPhase('unsupported'); return }
        recRef.current = rec
        rec.lang = resolveLang()
        rec.continuous = true
        rec.interimResults = true
        rec.onstart = () => setPhase('listening')
        rec.onresult = (event) => {
          const st = stRef.current
          if (st.manualStop || st.destroyed) return
          reconcileOwnership()
          st.silentEnds = 0
          st.interim = ''
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const r = event.results[i]
            if (r.isFinal) {
              const t = r[0].transcript
              // 去重：同会话尾部回显，或发送后引擎重报已消费文本，都跳过。
              const isEcho = st.finalText.endsWith(t) || st.deadText.endsWith(t)
              if (t && isEcho) continue
              st.finalText += t
              st.deadText = ''
            } else st.interim += r[0].transcript
          }
          // 去掉引擎回显前缀（同会话已定稿文字、已消费文字）。
          let interim = st.interim
          if (st.finalText && interim.indexOf(st.finalText) === 0) interim = interim.slice(st.finalText.length)
          if (st.deadText && interim.indexOf(st.deadText) === 0) interim = interim.slice(st.deadText.length)
          const full = (st.finalText + interim).trim()
          const text = st.base.trim() ? st.base.trim() + ' ' + full : full
          writeDraft(text)
        }
        rec.onerror = (event) => {
          const st = stRef.current
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            st.manualStop = true
            setPhase('error')
            setHint(zh ? '麦克风权限被拒绝，请在浏览器中允许麦克风后重试' : 'Microphone permission denied — allow the mic and try again')
          } else if (event.error === 'network') {
            st.manualStop = true
            setPhase('error')
            setHint(zh ? '语音识别网络错误，请重试' : 'Speech recognition network error — try again')
          } else if (event.error !== 'aborted' && event.error !== 'no-speech' && event.error !== 'audio-capture') {
            st.manualStop = true
            setPhase('error')
            setHint(zh ? '语音识别失败：' + event.error : 'Speech recognition failed: ' + event.error)
          }
        }
        rec.onend = () => {
          recRef.current = null
          const st = stRef.current
          if (st.destroyed || st.manualStop) return
          // 意外结束（静默超时等）：自动续听，保持会话；连续多次无结果才结束。
          st.silentEnds++
          if (st.silentEnds >= 6) { commit(); return }
          startRecognition()
        }
        try { rec.start() } catch (e) { setPhase('error') }
      }, [zh, commit, writeDraft, reconcileOwnership])

      const begin = React.useCallback(() => {
        const s = stRef.current
        const live = liveRef.current
        s.base = (live.input && live.input.draft) || ''
        s.finalText = ''
        s.interim = ''
        s.deadText = ''
        s.manualStop = false
        s.destroyed = false
        s.committed = false
        s.silentEnds = 0
        setHint('')
        setPhase('listening')
        startRecognition()
      }, [startRecognition])

      React.useEffect(() => () => {
        const s = stRef.current
        s.destroyed = true
        s.manualStop = true
        const rec = recRef.current
        recRef.current = null
        if (rec) { try { rec.abort() } catch (e) {} }
      }, [])

      const toggle = React.useCallback(() => {
        if (recRef.current) {
          // 手动停止：立即提交（幂等），避免依赖 onend 时序。
          const s = stRef.current
          s.manualStop = true
          const rec = recRef.current
          recRef.current = null
          try { rec.stop() } catch (e) {}
          commit()
          return
        }
        begin()
      }, [begin, commit])

      const s = stRef.current
      const listening = phase === 'listening'
      let title
      if (listening) {
        const shown = (s.finalText + ' ' + s.interim).trim()
        title = zh
          ? ('听写中… 点击停止' + (shown ? ' | ' + shown : ''))
          : ('Listening… click to stop' + (shown ? ' | ' + shown : ''))
      } else if (phase === 'error' || phase === 'unsupported') {
        title = hint || (zh ? '语音输入' : 'Voice input')
      } else {
        title = zh ? '语音输入（点击开始）' : 'Voice input (click to start)'
      }

      return React.createElement('button', {
        type: 'button',
        className: 'dshmic-btn',
        'data-listening': listening ? 'true' : 'false',
        'data-error': (phase === 'error' || phase === 'unsupported') ? 'true' : 'false',
        title,
        'aria-label': title,
        onClick: toggle,
      }, React.createElement('svg', {
        viewBox: '0 0 24 24', width: '17', height: '17', fill: 'none',
        stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round',
      },
        React.createElement('path', { d: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z' }),
        React.createElement('path', { d: 'M19 10v2a7 7 0 0 1-14 0v-2' }),
        React.createElement('line', { x1: '12', y1: '19', x2: '12', y2: '22' }),
      ))
    }

    function VoiceSettingsRow() {
      const cfg = React.useSyncExternalStore(subscribe, getSnapshot)
      const zh = isZh()
      return React.createElement('div', { className: 'dshmic-row' },
        React.createElement('div', { className: 'dshmic-rowText' },
          React.createElement('div', { className: 'dshmic-title' }, zh ? '语音输入' : 'Voice input'),
          React.createElement('div', { className: 'dshmic-desc' }, zh ? '用麦克风将语音转为文字并填入输入框' : 'Transcribe microphone speech into the composer'),
        ),
        React.createElement('label', { className: 'dshmic-control' },
          React.createElement('span', null, zh ? '语言' : 'Language'),
          React.createElement('select', {
            value: cfg.lang,
            onChange: (e) => setSetting({ lang: e.target.value }),
          },
            React.createElement('option', { value: 'auto' }, zh ? '跟随系统' : 'System'),
            React.createElement('option', { value: 'zh-CN' }, '中文'),
            React.createElement('option', { value: 'en-US' }, 'English'),
          ),
        ),
        React.createElement('label', { className: 'dshmic-control' },
          React.createElement('span', null, zh ? '标点' : 'Punctuation'),
          React.createElement('select', {
            value: cfg.punct,
            onChange: (e) => setSetting({ punct: e.target.value }),
          },
            React.createElement('option', { value: 'smart' }, zh ? '自动补全' : 'Auto-complete'),
            React.createElement('option', { value: 'keep' }, zh ? '保留原样' : 'Keep as-is'),
            React.createElement('option', { value: 'none' }, zh ? '去除标点' : 'Remove'),
          ),
        ),
        React.createElement('label', { className: 'dshmic-control' },
          React.createElement('input', {
            type: 'checkbox',
            checked: cfg.autoSend,
            onChange: (e) => setSetting({ autoSend: e.target.checked }),
          }),
          React.createElement('span', null, zh ? '识别后自动发送' : 'Auto-send when done'),
        ),
      )
    }

    slots.inject('conversation.input.right', () => slots.register(
      { name: 'conversation.input.right', id: 'mic-input', order: 0 },
      (props) => React.createElement(MicButton, props),
    ))
    slots.inject('settings.general.item', () => slots.register(
      { name: 'settings.general.item', id: 'voice-input', order: 30 },
      () => React.createElement(VoiceSettingsRow),
    ))
    }

    exports.name = "dsh-mic-input-client";
    exports.inject = ["slots"];
    exports.apply = apply;
    return module.exports;
  }
});
