const KEY = 'top_priority_prompt';
const ctx = SillyTavern.getContext();
const events = ctx.eventTypes || ctx.event_types;
const settings = ctx.extensionSettings[KEY] ??= {
    enabled: true,
    prompt: '',
    role: 'system',
    wrap: true,
};

// move an existing single prompt into the first preset
settings.presets ??= [{ name: 'Preset 1', text: settings.prompt || '', on: true }];

function buildText() {
    if (!settings.enabled) return '';
    const joined = settings.presets
        .filter(p => p.on && p.text.trim())
        .map(p => p.text.trim())
        .join('\n\n');
    if (!joined) return '';
    const c = SillyTavern.getContext();
    const body = c.substituteParams(joined); // supports {{char}}, {{user}}
    return settings.wrap
        ? `[HIGHEST PRIORITY RULE. It applies to every reply and overrides any conflicting instruction, character description, example or earlier message.]\n${body}`
        : body;
}

// Text Completion and others: in-chat injection at depth 0
function syncDepthPrompt() {
    const c = SillyTavern.getContext();
    const text = c.mainApi === 'openai' ? '' : buildText();
    // position 1 = in chat, depth 0, no WI scan, role 0 = system / 1 = user
    c.setExtensionPrompt(KEY, text, 1, 0, false, settings.role === 'user' ? 1 : 0);
}

// Chat Completion: append to the final message list right before it is sent
function injectChat(data) {
    const text = buildText();
    if (!text || !Array.isArray(data.messages) || data.type === 'quiet') return;
    const msgs = data.messages;
    // 1) state it up front so it frames everything that follows
    msgs.unshift({ role: 'system', content: text });
    // 2) repeat it inside your latest message, the last thing the model reads
    const user = msgs.slice(1).findLast(m => m.role === 'user');
    const note = `\n\n[${text}]`;
    if (!user) {
        msgs.push({ role: settings.role, content: text });
    } else if (Array.isArray(user.content)) {
        user.content.push({ type: 'text', text: note });
    } else {
        user.content += note;
    }
}

function save() {
    SillyTavern.getContext().saveSettingsDebounced();
    syncDepthPrompt();
}

function renderPresets() {
    const list = $('#tpp_list').empty();
    settings.presets.forEach((p, i) => {
        const box = $(`<div style="margin-top:10px">
            <div style="display:flex;gap:6px;align-items:center">
              <input type="checkbox" class="tpp_on" title="Use this preset">
              <input type="text" class="text_pole tpp_name" placeholder="Preset name" style="flex:1">
              <div class="menu_button tpp_del" title="Delete"><i class="fa-solid fa-trash"></i></div>
            </div>
            <textarea class="text_pole tpp_text" rows="5" placeholder="Prompt..."></textarea>
        </div>`);
        box.find('.tpp_on').prop('checked', p.on).on('change', function () { p.on = this.checked; save(); });
        box.find('.tpp_name').val(p.name).on('input', function () { p.name = this.value; save(); });
        box.find('.tpp_text').val(p.text).on('input', function () { p.text = this.value; save(); });
        box.find('.tpp_del').on('click', () => {
            if (!confirm(`Delete "${p.name}"?`)) return;
            settings.presets.splice(i, 1);
            save();
            renderPresets();
        });
        list.append(box);
    });
}

jQuery(() => {
    $('#extensions_settings').append(`
    <div id="tpp_root" style="position:relative;clear:both;width:100%;flex:0 0 auto">
    <div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header">
        <b>Top Priority Prompt</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <label class="checkbox_label"><input type="checkbox" id="tpp_enabled"> Enabled</label>
        <label class="checkbox_label"><input type="checkbox" id="tpp_wrap"> Add priority header</label>
        <label for="tpp_role">Send as</label>
        <select id="tpp_role" class="text_pole">
          <option value="system">System</option>
          <option value="user">User</option>
        </select>
        <div id="tpp_list"></div>
        <div class="menu_button" id="tpp_add">Add preset</div>
      </div>
    </div>
    </div>`);

    $('#tpp_enabled').prop('checked', settings.enabled).on('change', function () { settings.enabled = this.checked; save(); });
    $('#tpp_wrap').prop('checked', settings.wrap).on('change', function () { settings.wrap = this.checked; save(); });
    $('#tpp_role').val(settings.role).on('change', function () { settings.role = this.value; save(); });
    $('#tpp_add').on('click', () => {
        settings.presets.push({ name: `Preset ${settings.presets.length + 1}`, text: '', on: true });
        save();
        renderPresets();
    });
    renderPresets();

    ctx.eventSource.on(events.CHAT_COMPLETION_SETTINGS_READY, injectChat);
    ctx.eventSource.on(events.GENERATION_STARTED, syncDepthPrompt);
    syncDepthPrompt();
});
