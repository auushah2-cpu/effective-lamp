const KEY = 'top_priority_prompt';
const ctx = SillyTavern.getContext();
const events = ctx.eventTypes || ctx.event_types;
const settings = ctx.extensionSettings[KEY] ??= {
    enabled: true,
    prompt: '',
    role: 'system',
    wrap: true,
};

function buildText() {
    if (!settings.enabled || !settings.prompt.trim()) return '';
    const c = SillyTavern.getContext();
    const body = c.substituteParams(settings.prompt.trim()); // supports {{char}}, {{user}}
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

jQuery(() => {
    $('#extensions_settings2').append(`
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
        <textarea id="tpp_prompt" class="text_pole" rows="8" placeholder="Your top priority prompt..."></textarea>
      </div>
    </div>`);

    $('#tpp_enabled').prop('checked', settings.enabled).on('change', function () { settings.enabled = this.checked; save(); });
    $('#tpp_wrap').prop('checked', settings.wrap).on('change', function () { settings.wrap = this.checked; save(); });
    $('#tpp_role').val(settings.role).on('change', function () { settings.role = this.value; save(); });
    $('#tpp_prompt').val(settings.prompt).on('input', function () { settings.prompt = this.value; save(); });

    ctx.eventSource.on(events.CHAT_COMPLETION_SETTINGS_READY, injectChat);
    ctx.eventSource.on(events.GENERATION_STARTED, syncDepthPrompt);
    syncDepthPrompt();
});
