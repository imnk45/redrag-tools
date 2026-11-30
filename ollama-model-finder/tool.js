/* ============================================
   Local AI & Ollama Model Finder - Core Logic
   Requires: shared/js/core.js, shared/js/components.js
   ============================================ */

(function (global) {
  'use strict';

  const RT = global.RT;
  if (!RT) {
    console.error('[RTTool] Core not loaded');
    return;
  }

  const { dom, utils, shell, analytics } = RT;
  const components = global.RT.components || {};
  const SLUG = 'ollama-model-finder';

  const DEFAULTS = {
    vram: 8,
    ram: 16,
    task: 'allrounder',
    context: '4k'
  };

  const state = {
    data: null,
    vram: DEFAULTS.vram,
    ram: DEFAULTS.ram,
    task: DEFAULTS.task,
    context: DEFAULTS.context
  };

  const els = {};

  function cacheDOM() {
    els.vram = dom.$('#select-vram');
    els.ram = dom.$('#select-ram');
    els.task = dom.$('#select-task');
    els.context = dom.$('#select-context');
    els.hwBar = dom.$('#hw-summary');
    els.cards = dom.$('#model-cards');
    els.upgrade = dom.$('#upgrade-advice');
    els.btnReset = dom.$('#btn-reset');
  }

  function evaluateModel(model, vram, ram, context, constants) {
    const effectiveGpu = Math.max(0, vram - constants.vramReserveGB);
    const effectiveCpu = ram * constants.cpuRamFactor;
    const footprint = Number((model.vramNeededGB + (context === 'long' ? model.longContextAddGB : 0)).toFixed(1));

    if (vram > 0 && footprint <= effectiveGpu) {
      return {
        fitClass: 1,
        fitLabel: '100% VRAM Fit',
        fitBadgeClass: 'omf-badge--vram',
        footprint,
        speed: model.speedGpu
      };
    }

    if (
      vram > 0 &&
      footprint > effectiveGpu &&
      (footprint - effectiveGpu) <= constants.hybridMaxOverflowGB &&
      ram >= constants.hybridMinSystemRamGB
    ) {
      return {
        fitClass: 2,
        fitLabel: 'Hybrid GPU + RAM',
        fitBadgeClass: 'omf-badge--hybrid',
        footprint,
        speed: '8–18 tok/s (est., partial offload)'
      };
    }

    if (vram === 0 && footprint <= effectiveCpu) {
      return {
        fitClass: 3,
        fitLabel: 'CPU-Only Fit',
        fitBadgeClass: 'omf-badge--cpu',
        footprint,
        speed: model.speedCpu
      };
    }

    return null;
  }

  function getRecommendations() {
    if (!state.data) return [];
    const { models, constants } = state.data;

    const evaluated = [];
    for (const model of models) {
      const fit = evaluateModel(model, state.vram, state.ram, state.context, constants);
      if (!fit) continue;
      const isTaskMatch = model.tasks.includes(state.task);
      evaluated.push({ model, fit, isTaskMatch });
    }

    evaluated.sort((a, b) => {
      if (a.isTaskMatch !== b.isTaskMatch) return a.isTaskMatch ? -1 : 1;
      if (a.fit.fitClass !== b.fit.fitClass) return a.fit.fitClass - b.fit.fitClass;
      return b.model.vramNeededGB - a.model.vramNeededGB;
    });

    return evaluated.slice(0, 4);
  }

  function renderUpgradeBox(recs) {
    const prices = state.data.prices_india_nov_2026;
    const usedChecker = 'https://tools.redrag.in/used-gpu-price-checker/';
    const used3060Guide = 'https://www.redrag.in/2026/07/used-RTX-3060-12GB-price-India.html';
    const noGpuGuide = 'https://www.redrag.in/2026/09/how-to-run-ai-on-laptop-without-gpu-in.html';
    const aiBuildGuide = 'https://www.redrag.in/2026/07/best-budget-ai-pc-build-india-2026.html';

    if (state.ram === 8) {
      els.upgrade.hidden = false;
      els.upgrade.innerHTML =
        `<strong>India Upgrade Advice (checked Nov 2026):</strong> With 8 GB system RAM, Windows leaves only ~4.4 GB usable, blocking 7B+ models and Hybrid GPU+RAM offload. ` +
        `First upgrade to a <strong>16 GB dual-channel RAM kit (${prices.ram_16gb_ddr4}, approx. Nov 2026)</strong>. ` +
        `If you also want fast local AI on a desktop, a <strong>used RTX 3060 12GB (${prices.rtx_3060_12gb_used} used; below ₹20,000 is scam territory)</strong> unlocks 12B–14B models — check fair rates on our ` +
        `<a href="${usedChecker}">Used GPU Price Checker</a> and read the <a href="${used3060Guide}">Used RTX 3060 12GB India Guide</a>.`;
      return;
    }

    if (state.vram <= 6) {
      els.upgrade.hidden = false;
      els.upgrade.innerHTML =
        `<strong>India Upgrade Advice (checked Nov 2026):</strong> Your ${state.vram === 0 ? 'CPU-only setup' : `${state.vram} GB GPU`} limits speed or forces small models. ` +
        `For desktops, the best value local-AI card in India is a <strong>used RTX 3060 12GB (${prices.rtx_3060_12gb_used} used; avoid listings below ₹20,000)</strong> — verify prices with the ` +
        `<a href="${usedChecker}">Used GPU Price Checker</a>. On a laptop without a GPU, follow our <a href="${noGpuGuide}">No-GPU Laptop Setup Guide</a>.`;
      return;
    }

    if (state.vram === 8 && (state.context === 'long' || recs.some(r => r.fit.fitClass === 2))) {
      els.upgrade.hidden = false;
      els.upgrade.innerHTML =
        `<strong>India Upgrade Tip (checked Nov 2026):</strong> 8 GB VRAM handles 7B–8B models at 4K context, but 16K–32K context pushes them into Hybrid RAM offload. ` +
        `Stepping up to a 12 GB card like a <strong>used RTX 3060 12GB (${prices.rtx_3060_12gb_used} used)</strong> keeps 7B–14B models inside VRAM — check rates on our ` +
        `<a href="${usedChecker}">Used GPU Price Checker</a> or plan a multi-GPU rig in our <a href="${aiBuildGuide}">Budget AI PC Build Guide</a>.`;
      return;
    }

    els.upgrade.hidden = true;
    els.upgrade.innerHTML = '';
  }

  function renderResults() {
    if (!state.data) return;
    const { constants } = state.data;
    const effectiveGpu = Math.max(0, state.vram - constants.vramReserveGB).toFixed(1);
    const effectiveCpu = (state.ram * constants.cpuRamFactor).toFixed(1);

    els.hwBar.innerHTML = state.vram > 0
      ? `<span>Usable GPU VRAM: <strong>~${effectiveGpu} GB</strong> (after 0.6 GB Windows reserve)</span> • <span>Hybrid CPU+RAM limit: <strong>${state.ram >= 16 ? '+3.0 GB overflow allowed' : 'Requires 16 GB+ RAM'}</strong></span>`
      : `<span>Mode: <strong>CPU-Only</strong></span> • <span>Usable RAM budget: <strong>~${effectiveCpu} GB</strong> (55% of ${state.ram} GB)</span>`;

    const recs = getRecommendations();
    if (recs.length === 0) {
      els.cards.innerHTML = '<div class="rt-card" style="grid-column:1/-1;padding:var(--rt-space-4);"><p style="margin:0;color:var(--rt-text-secondary);">No models fit safely under this exact memory + context combination. Try switching Context Length to <strong>Standard 4K</strong> or upgrading RAM to 16 GB+.</p></div>';
      renderUpgradeBox(recs);
      return;
    }

    els.cards.innerHTML = recs.map((item, idx) => {
      const { model, fit } = item;
      const isBest = idx === 0;
      const cardCls = isBest ? 'omf-card omf-card--best' : 'omf-card';
      const bestTag = isBest ? '<span class="omf-badge omf-badge--best">Best pick for you</span>' : '';

      return `
        <article class="${cardCls}">
          <div class="omf-card-top">
            <div>
              <h3 class="omf-model-title">${utils.escapeHtml(model.name)}</h3>
              <span class="omf-quant">${utils.escapeHtml(model.quantization)}</span>
            </div>
            <div class="omf-badges">
              ${bestTag}
              <span class="omf-badge ${fit.fitBadgeClass}">${utils.escapeHtml(fit.fitLabel)}</span>
            </div>
          </div>

          <div class="omf-specs">
            <div>
              <div class="omf-spec-k">Download</div>
              <div class="omf-spec-v">${model.downloadSizeGB} GB</div>
            </div>
            <div>
              <div class="omf-spec-k">Memory Needed</div>
              <div class="omf-spec-v">${fit.footprint} GB</div>
            </div>
            <div>
              <div class="omf-spec-k">Speed (Est.)</div>
              <div class="omf-spec-v">${utils.escapeHtml(fit.speed)}</div>
            </div>
          </div>

          <p class="omf-bestfor"><strong>Best for:</strong> ${utils.escapeHtml(model.bestFor)}</p>

          <div class="omf-cmd-row">
            <code class="omf-cmd-code">${utils.escapeHtml(model.command)}</code>
            <button type="button" class="rt-btn rt-btn--primary omf-copy-btn" data-cmd="${utils.escapeHtml(model.command)}">Copy</button>
          </div>
        </article>
      `;
    }).join('');

    renderUpgradeBox(recs);
  }

  function bindEvents() {
    const onChange = () => {
      state.vram = Number(els.vram.value);
      state.ram = Number(els.ram.value);
      state.task = els.task.value;
      state.context = els.context.value;
      renderResults();
    };

    [els.vram, els.ram, els.task, els.context].forEach(el => {
      if (el) el.addEventListener('change', onChange);
    });

    if (els.cards) {
      els.cards.addEventListener('click', async (e) => {
        const btn = e.target.closest('.omf-copy-btn');
        if (!btn) return;
        const cmd = btn.getAttribute('data-cmd');
        const ok = await utils.copyToClipboard(cmd);
        if (components.Toast) {
          components.Toast.show({
            message: ok ? `Copied: ${cmd}` : 'Could not copy command.',
            type: ok ? 'success' : 'error',
            duration: 2500
          });
        }
        if (ok) analytics.trackTool(SLUG, 'copy_command');
      });
    }

    if (els.btnReset) {
      els.btnReset.addEventListener('click', () => {
        state.vram = DEFAULTS.vram;
        state.ram = DEFAULTS.ram;
        state.task = DEFAULTS.task;
        state.context = DEFAULTS.context;
        els.vram.value = String(DEFAULTS.vram);
        els.ram.value = String(DEFAULTS.ram);
        els.task.value = DEFAULTS.task;
        els.context.value = DEFAULTS.context;
        renderResults();
        if (components.Toast) {
          components.Toast.show({ message: 'Reset to 8 GB VRAM • 16 GB RAM • 4K', type: 'info', duration: 2500 });
        }
        analytics.trackTool(SLUG, 'reset');
      });
    }
  }

  function initFAQ() {
    const container = dom.$('#faq-container');
    if (!container || !components.FAQ) return;

    const items = [
      {
        question: 'Can I use Ollama models completely offline?',
        answer: '<p>Yes. Once you download a model using <code>ollama pull</code> or <code>ollama run</code>, the weights stay on your SSD and Ollama runs 100% locally with zero internet access or cloud API calls.</p>'
      },
      {
        question: 'What does Q4_K_M mean in Ollama?',
        answer: '<p><code>Q4_K_M</code> is Ollama’s default 4-bit K-quantization format. It compresses 16-bit model weights down to roughly a quarter of their original size so 7B–14B models fit onto consumer GPUs and laptops with minimal perceived quality loss for everyday tasks.</p>'
      },
      {
        question: 'Can I run Ollama on 8 GB RAM without a GPU?',
        answer: '<p>Yes, but only compact 2B to 3.8B models (such as Gemma 2 2B, Llama 3.2 3B, Qwen 2.5 Coder 3B, or Phi-4 Mini). Windows 11 uses roughly 4–5 GB of RAM at idle, leaving around 4.4 GB usable, which is not enough for 7B or 8B models.</p>'
      },
      {
        question: 'Does Ollama use the same VRAM as LM Studio?',
        answer: '<p>Very close. Both Ollama and LM Studio run on <code>llama.cpp</code> under the hood, so model weights and KV-cache footprints are nearly identical for the same GGUF quantization and context length. Minor differences come from default context sizes and parallel request slots.</p>'
      },
      {
        question: 'Why does increasing context length (16K–32K) push models out of VRAM?',
        answer: '<p>Every token in your conversation history reserves Key-Value (KV) cache memory up front. Jumping from 4K to 16K–32K context adds roughly 1.5–2.5+ GB on 7B–14B models at default FP16 cache precision. Use our <a href="https://tools.redrag.in/vram-calculator/">VRAM Calculator</a> to inspect exact context math.</p>'
      }
    ];

    components.FAQ.init({
      container: container,
      items: items,
      showSchema: true,
      openFirst: false
    });
  }

  async function init() {
    cacheDOM();
    try {
      const res = await fetch('data.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
    } catch (err) {
      console.error('[RTTool] Failed to load data.json:', err);
      if (components.Toast) {
        components.Toast.show({ message: 'Failed to load model library. Please refresh.', type: 'error', duration: 5000 });
      }
      return;
    }

    bindEvents();
    renderResults();
    initFAQ();
    analytics.trackTool(SLUG, 'load');
  }

  dom.ready(() => {
    shell.ready.then(init).catch(err => {
      console.error('[RTTool] Init failed:', err);
    });
  });

})(window);
