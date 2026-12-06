// =========================================================
// UTILITY HELPERS
// =========================================================
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function refreshIcons() {
    if (typeof lucide !== 'undefined') {
        lucide.createIcons();
    }
}

// =========================================================
// THEME MANAGER (DARK / LIGHT MODE)
// =========================================================
class ThemeManager {
    constructor() {
        this.mode = localStorage.getItem('quiz_pulse_theme') || 'dark';
    }

    init() {
        this.apply(this.mode, false);
    }

    apply(mode, playSfx = false) {
        this.mode = mode === 'light' ? 'light' : 'dark';
        localStorage.setItem('quiz_pulse_theme', this.mode);

        const root = document.documentElement;
        if (this.mode === 'dark') {
            root.classList.add('dark');
        } else {
            root.classList.remove('dark');
        }

        const iconWrap = document.getElementById('theme-icon-wrap');
        const label = document.getElementById('theme-label');
        if (iconWrap) {
            iconWrap.innerHTML = this.mode === 'dark'
                ? '<i data-lucide="moon" class="w-3.5 h-3.5 text-amber-300"></i>'
                : '<i data-lucide="sun" class="w-3.5 h-3.5 text-amber-500"></i>';
        }
        if (label) {
            label.textContent = this.mode === 'dark' ? 'Dark' : 'Light';
        }
        refreshIcons();
        if (playSfx && typeof sound !== 'undefined') {
            sound.playClick();
        }
    }

    toggle() {
        this.apply(this.mode === 'dark' ? 'light' : 'dark', true);
    }
}

const theme = new ThemeManager();

// =========================================================
// INTERACTIVE 8-BIT PIXEL AUDIO SYNTHESIZER ENGINE
// =========================================================
class PixelSoundEngine {
    constructor() {
        const savedMuted = localStorage.getItem('quiz_pulse_audio_muted');
        const savedBgm = localStorage.getItem('quiz_pulse_audio_bgm');
        const savedVol = localStorage.getItem('quiz_pulse_audio_vol');

        this.enabled = savedMuted !== 'true';
        this.bgmEnabled = savedBgm !== 'false';
        this.volume = savedVol !== null ? Math.min(1, Math.max(0, parseFloat(savedVol))) : 0.7;

        this.ctx = null;
        this.masterGain = null;
        this.noiseBuffer = null;
        this.lastHoverAt = 0;
        this.lastHoverEl = null;
        this.userInteracted = false;
        this.suppressHoverUntil = 0;

        // Chiptune BGM Sequencer State
        this.bgmMode = null; // null | 'lobby' | 'race'
        this.bgmTimer = null;
        this.bgmStep = 0;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return false;
            this.ctx = new AudioCtx();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = this.enabled ? this.volume : 0;
            this.masterGain.connect(this.ctx.destination);
            this._buildNoiseBuffer();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
        return true;
    }

    _buildNoiseBuffer() {
        if (!this.ctx) return;
        const length = Math.floor(this.ctx.sampleRate * 0.25);
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        // Quantized 8-bit LFSR-style stepped noise
        let hold = 0;
        for (let i = 0; i < length; i++) {
            if (i % 4 === 0) hold = Math.random() * 2 - 1;
            data[i] = hold;
        }
        this.noiseBuffer = buffer;
    }

    attachInteractiveListeners() {
        this.suppressHoverUntil = performance.now() + 800;

        const unlock = () => {
            this.userInteracted = true;
            if (this.enabled) this.init();
            if (this.bgmMode && this.enabled && this.bgmEnabled && !this.bgmTimer) {
                this._runBgmLoop();
            }
        };
        document.addEventListener('pointerdown', unlock, { passive: true });
        document.addEventListener('keydown', unlock, { passive: true });

        // Silence hover/auto audio when returning via browser Back, focus, or tab switch
        const onReturnToPage = () => {
            this.suppressHoverUntil = performance.now() + 800;
            this.lastHoverEl = null;
        };
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('pageshow', onReturnToPage, { passive: true });
            window.addEventListener('focus', onReturnToPage, { passive: true });
            window.addEventListener('pagehide', () => this._pauseBgmLoop(), { passive: true });
        }
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this._pauseBgmLoop();
            } else {
                onReturnToPage();
                if (this.bgmMode && this.enabled && this.bgmEnabled && this.userInteracted && !this.bgmTimer) {
                    this._runBgmLoop();
                }
            }
        }, { passive: true });

        // Interactive hover pixel blip (only after user interaction and not right after page open/return)
        document.addEventListener('mouseover', (e) => {
            if (!this.enabled || !this.userInteracted) return;
            if (!this.ctx || this.ctx.state !== 'running') return;
            const now = performance.now();
            if (now < this.suppressHoverUntil) return;
            const target = e.target.closest('button, a, label[class*="cursor-pointer"], .cursor-pointer');
            if (!target || target.disabled) return;
            if (target === this.lastHoverEl) return;
            this.lastHoverEl = target;
            if (now - this.lastHoverAt < 75) return;
            this.lastHoverAt = now;
            this.playHover();
        }, { passive: true });

        document.addEventListener('mouseout', (e) => {
            if (this.lastHoverEl && !this.lastHoverEl.contains(e.relatedTarget)) {
                this.lastHoverEl = null;
            }
        }, { passive: true });

        // Interactive click pixel select
        document.addEventListener('click', (e) => {
            this.userInteracted = true;
            const panel = document.getElementById('audio-panel');
            const settingsBtn = document.getElementById('audio-settings-btn');
            if (panel && !panel.classList.contains('hidden')) {
                if (!panel.contains(e.target) && (!settingsBtn || !settingsBtn.contains(e.target))) {
                    panel.classList.add('hidden');
                }
            }
            if (!this.enabled) return;
            const target = e.target.closest('button, select');
            if (!target || target.disabled) return;
            if (target.id === 'audio-btn') return;
            const handlerAttr = target.getAttribute('onclick') || '';
            if (handlerAttr.includes('showHome') || handlerAttr.includes('leaveRoom')) return;
            this.playClick();
        }, true);

        this.updateUI();
    }

    updateUI() {
        const iconWrap = document.getElementById('audio-icon-wrap');
        const eq = document.getElementById('audio-eq');
        const status = document.getElementById('audio-status');
        const bgmBtn = document.getElementById('bgm-btn');
        const bgmStatus = document.getElementById('bgm-status');
        const panelBgmState = document.getElementById('audio-panel-bgm-state');
        const panelState = document.getElementById('audio-panel-state');
        const slider = document.getElementById('audio-volume-slider');
        const volLabel = document.getElementById('audio-volume-label');

        if (iconWrap) {
            iconWrap.innerHTML = this.enabled
                ? '<i data-lucide="volume-2" class="w-3.5 h-3.5 text-emerald-500"></i>'
                : '<i data-lucide="volume-x" class="w-3.5 h-3.5 text-rose-500"></i>';
        }
        if (eq) {
            eq.className = this.enabled
                ? 'pixel-eq playing text-emerald-500'
                : 'pixel-eq muted text-zinc-400';
        }
        if (status) {
            status.textContent = this.enabled ? 'Pixel On' : 'Muted';
        }
        if (bgmBtn) {
            if (this.enabled && this.bgmEnabled) {
                bgmBtn.classList.add('text-emerald-600', 'dark:text-emerald-400');
                bgmBtn.classList.remove('opacity-50');
            } else {
                bgmBtn.classList.remove('text-emerald-600', 'dark:text-emerald-400');
                bgmBtn.classList.add('opacity-50');
            }
        }
        if (bgmStatus) {
            bgmStatus.textContent = this.bgmEnabled ? 'BGM' : 'BGM Off';
        }
        if (panelBgmState) {
            panelBgmState.textContent = this.bgmEnabled ? 'ON' : 'OFF';
            panelBgmState.className = this.bgmEnabled
                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                : 'text-zinc-400 font-bold';
        }
        if (panelState) {
            panelState.textContent = this.enabled ? 'AKTIF' : 'MUTED';
            panelState.className = this.enabled
                ? 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400';
        }
        if (slider) slider.value = Math.round(this.volume * 100);
        if (volLabel) volLabel.textContent = `${Math.round(this.volume * 100)}%`;

        refreshIcons();
    }

    toggleMute() {
        this.enabled = !this.enabled;
        localStorage.setItem('quiz_pulse_audio_muted', String(!this.enabled));

        if (this.enabled) {
            this.init();
            if (this.masterGain && this.ctx) {
                this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
            }
            this.playPowerUp();
            if (this.bgmMode && this.bgmEnabled) {
                this._runBgmLoop();
            }
        } else {
            if (this.masterGain && this.ctx) {
                this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
            }
            this._pauseBgmLoop();
        }
        this.updateUI();
    }

    // Backwards-compatible alias
    toggleToggle() {
        this.toggleMute();
    }

    toggleBgm() {
        this.bgmEnabled = !this.bgmEnabled;
        localStorage.setItem('quiz_pulse_audio_bgm', String(this.bgmEnabled));
        if (!this.bgmEnabled) {
            this._pauseBgmLoop();
        } else if (this.enabled && this.bgmMode) {
            this.init();
            this._runBgmLoop();
        }
        this.updateUI();
    }

    togglePanel() {
        const panel = document.getElementById('audio-panel');
        if (panel) panel.classList.toggle('hidden');
    }

    setVolume(val) {
        const pct = Math.min(100, Math.max(0, Number(val)));
        this.volume = pct / 100;
        localStorage.setItem('quiz_pulse_audio_vol', String(this.volume));
        if (this.masterGain && this.ctx && this.enabled) {
            this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
        }
        const volLabel = document.getElementById('audio-volume-label');
        if (volLabel) volLabel.textContent = `${pct}%`;
    }

    // Core 8-bit chiptune note primitive
    playTone(freq, type = 'square', duration = 0.08, gainLevel = 0.12, delay = 0, slideTo = null) {
        if (!this.enabled || this.volume <= 0) return;
        if (!this.init() || !this.ctx || !this.masterGain) return;
        try {
            const start = this.ctx.currentTime + delay;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, start);
            if (slideTo) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
            }
            // Crisp retro ADSR envelope
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.linearRampToValueAtTime(gainLevel, start + 0.005);
            gain.gain.setValueAtTime(gainLevel * 0.85, start + Math.max(0.01, duration * 0.7));
            gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

            osc.connect(gain);
            gain.connect(this.masterGain);
            osc.start(start);
            osc.stop(start + duration + 0.01);
        } catch (e) {}
    }

    playNoise(duration = 0.04, gainLevel = 0.05, delay = 0) {
        if (!this.enabled || this.volume <= 0) return;
        if (!this.init() || !this.ctx || !this.noiseBuffer || !this.masterGain) return;
        try {
            const start = this.ctx.currentTime + delay;
            const src = this.ctx.createBufferSource();
            src.buffer = this.noiseBuffer;

            const filter = this.ctx.createBiquadFilter();
            filter.type = 'highpass';
            filter.frequency.setValueAtTime(1800, start);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(gainLevel, start);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

            src.connect(filter);
            filter.connect(gain);
            gain.connect(this.masterGain);
            src.start(start);
            src.stop(start + duration);
        } catch (e) {}
    }

    playBeep(freq = 440, type = 'square', duration = 0.1) {
        this.playTone(freq, type, duration, 0.1);
    }

    playHover() {
        this.playTone(1046.5, 'square', 0.025, 0.022);
    }

    playClick() {
        this.playTone(587.33, 'square', 0.035, 0.06, 0, 880);
    }

    playFlip() {
        this.playTone(392, 'triangle', 0.045, 0.1, 0, 784);
    }

    playPowerUp() {
        // Classic 8-bit coin/powerup chime
        const notes = [659.25, 783.99, 1318.5, 1046.5, 1174.66, 1567.98];
        notes.forEach((f, idx) => this.playTone(f, 'square', 0.065, 0.09, idx * 0.055));
    }

    playJoin() {
        // B5 -> E6 pixel coin
        this.playTone(987.77, 'square', 0.06, 0.09, 0);
        this.playTone(1318.51, 'square', 0.16, 0.09, 0.06);
    }

    playCountdown(num) {
        if (num > 0) {
            this.playTone(440, 'square', 0.12, 0.11);
            this.playTone(220, 'triangle', 0.12, 0.1);
        } else {
            // GO!
            this.playTone(523.25, 'square', 0.07, 0.11, 0);
            this.playTone(659.25, 'square', 0.07, 0.11, 0.06);
            this.playTone(783.99, 'square', 0.07, 0.11, 0.12);
            this.playTone(1046.5, 'square', 0.22, 0.12, 0.18);
        }
    }

    playCorrect(streak = 1) {
        // Pitch rises with combo streak
        const boost = Math.pow(1.059463, Math.min(streak - 1, 7));
        this.playTone(587.33 * boost, 'square', 0.07, 0.1, 0);
        this.playTone(880 * boost, 'square', 0.11, 0.11, 0.07);
        if (streak >= 3) {
            this.playTone(1174.66 * boost, 'square', 0.14, 0.09, 0.14);
        }
    }

    playWrong() {
        this.playTone(246.94, 'sawtooth', 0.11, 0.1, 0, 196);
        this.playTone(174.61, 'sawtooth', 0.2, 0.1, 0.1, 110);
        this.playNoise(0.08, 0.05, 0.02);
    }

    playTick(urgent = false) {
        if (urgent) {
            this.playTone(880, 'square', 0.04, 0.08);
            this.playNoise(0.025, 0.04);
        } else {
            this.playNoise(0.015, 0.02);
        }
    }

    playVictory() {
        const melody = [
            { f: 523.25, d: 0.09, t: 0 },
            { f: 659.25, d: 0.09, t: 0.09 },
            { f: 783.99, d: 0.09, t: 0.18 },
            { f: 1046.5, d: 0.16, t: 0.27 },
            { f: 783.99, d: 0.09, t: 0.45 },
            { f: 1046.5, d: 0.32, t: 0.56 }
        ];
        melody.forEach(n => {
            this.playTone(n.f, 'square', n.d, 0.1, n.t);
            this.playTone(n.f / 2, 'triangle', n.d, 0.09, n.t);
        });
    }

    // 8-Bit Chiptune BGM Sequencer
    startBgm(mode = 'race') {
        this.bgmMode = mode;
        this.bgmStep = 0;
        if (this.enabled && this.bgmEnabled) {
            this.init();
            this._runBgmLoop();
        }
    }

    stopBgm() {
        this.bgmMode = null;
        this._pauseBgmLoop();
    }

    _pauseBgmLoop() {
        if (this.bgmTimer) {
            clearInterval(this.bgmTimer);
            this.bgmTimer = null;
        }
    }

    _runBgmLoop() {
        this._pauseBgmLoop();
        if (!this.enabled || !this.bgmEnabled || !this.bgmMode) return;

        // 16-step chiptune patterns
        const raceLead = [523.25, 0, 659.25, 783.99, 659.25, 0, 587.33, 659.25, 523.25, 0, 783.99, 880, 783.99, 659.25, 587.33, 0];
        const raceBass = [130.81, 130.81, 196.0, 130.81, 146.83, 146.83, 220.0, 146.83, 164.81, 164.81, 246.94, 164.81, 196.0, 196.0, 146.83, 196.0];

        const lobbyLead = [392.0, 0, 493.88, 0, 587.33, 0, 493.88, 392.0, 440.0, 0, 523.25, 0, 587.33, 0, 440.0, 0];
        const lobbyBass = [98.0, 0, 146.83, 0, 110.0, 0, 164.81, 0, 130.81, 0, 196.0, 0, 146.83, 0, 196.0, 0];

        const intervalMs = this.bgmMode === 'race' ? 195 : 250;

        this.bgmTimer = setInterval(() => {
            if (!this.enabled || !this.bgmEnabled || !this.bgmMode) {
                this._pauseBgmLoop();
                return;
            }
            const step = this.bgmStep % 16;
            const lead = this.bgmMode === 'race' ? raceLead[step] : lobbyLead[step];
            const bass = this.bgmMode === 'race' ? raceBass[step] : lobbyBass[step];

            if (lead > 0) {
                this.playTone(lead, 'square', 0.12, this.bgmMode === 'race' ? 0.032 : 0.024);
            }
            if (bass > 0) {
                this.playTone(bass, 'triangle', 0.16, 0.045);
            }
            if (this.bgmMode === 'race' && step % 2 === 1) {
                this.playNoise(0.025, 0.014);
            }
            this.bgmStep++;
        }, intervalMs);
    }
}

const sound = new PixelSoundEngine();

// =========================================================
// DEFAULT SAMPLE QUIZZES
// =========================================================
const defaultQuizzes = [
    {
        id: 'q-cs-01',
        title: 'Computer Science & Systems',
        category: 'SAINS KOMPUTER',
        description: 'Prinsip mendasar arsitektur perangkat lunak, sistem terdistribusi, dan struktur data.',
        questions: [
            {
                q: 'Manakah protokol yang beroperasi pada Transport Layer dengan koneksi handal?',
                options: ['UDP', 'TCP', 'HTTP', 'IP'],
                answer: 1
            },
            {
                q: 'Struktur data mana yang menerapkan prinsip LIFO (Last In First Out)?',
                options: ['Queue', 'Array', 'Stack', 'Linked List'],
                answer: 2
            },
            {
                q: 'Komposisi waktu terbaik (Best-case time complexity) dari Quicksort adalah?',
                options: ['O(n)', 'O(n log n)', 'O(n²)', 'O(1)'],
                answer: 1
            }
        ]
    },
    {
        id: 'q-hist-02',
        title: 'Sejarah & Peradaban Dunia',
        category: 'SEJARAH',
        description: 'Uji pemahaman mengenai peristiwa krusial dan perkembangan sejarah peradaban.',
        questions: [
            {
                q: 'Tahun berapakah Revolusi Industri pertama kali dimulai di Inggris?',
                options: ['Abad ke-17', 'Pertengahan Abad ke-18', 'Awal Abad ke-19', 'Akhir Abad ke-16'],
                answer: 1
            },
            {
                q: 'Siapa tokoh pendiri Kekaisaran Mongol pada abad ke-13?',
                options: ['Kubilai Khan', 'Timur Lenk', 'Genghis Khan', 'Attila'],
                answer: 2
            }
        ]
    },
    {
        id: 'q-phys-03',
        title: 'Fisika & Kosmologi Modern',
        category: 'FISIKA',
        description: 'Mekanika kuantum, teori relativitas, dan konsep dasar astronomi fisik.',
        questions: [
            {
                q: 'Siapa ilmuwan yang merumuskan Teori Relativitas Umum?',
                options: ['Isaac Newton', 'Albert Einstein', 'Niels Bohr', 'Max Planck'],
                answer: 1
            },
            {
                q: 'Kecepatan cahaya di ruang hampa udara adalah sekitar?',
                options: ['300.000 km/s', '150.000 km/s', '1.000.000 km/s', '30.000 km/s'],
                answer: 0
            },
            {
                q: 'Partikel subatomik yang bermuatan positif adalah?',
                options: ['Elektron', 'Neutron', 'Proton', 'Foton'],
                answer: 2
            }
        ]
    }
];

// =========================================================
// MAIN SOLO APPLICATION ENGINE
// =========================================================
class QuizApp {
    constructor() {
        this.defaultIds = new Set(defaultQuizzes.map(q => q.id));
        this.currentUserId = null;
        this.quizzes = this.cloneDefaultQuizzes();
        this.highScores = this.loadScoresForUser(null);
        this.activeQuiz = null;
        this.activeMode = null;
        this.score = 0;
        this.timerInterval = null;
        this.secondsElapsed = 0;
        this._isAiDraft = false;

        // Kahoot state & review tracking
        this.kahootIndex = 0;
        this.userAnswers = [];

        // Match state
        this.matchSelectedLeft = null;
        this.matchSelectedRight = null;
        this.matchPairsCount = 0;

        // Memory state
        this.memoryCards = [];
        this.flippedCards = [];
        this.matchedPairs = 0;
        this.memoryMoves = 0;
    }

    cloneDefaultQuizzes() {
        return defaultQuizzes.map(q => ({
            id: q.id,
            title: q.title,
            category: q.category,
            description: q.description,
            isDefault: true,
            questions: q.questions.map(item => ({
                q: item.q,
                options: [...item.options],
                answer: item.answer
            }))
        }));
    }

    loadScoresForUser(userId) {
        const key = `quiz_pulse_scores_${userId || 'guest'}`;
        try {
            return JSON.parse(localStorage.getItem(key)) || {};
        } catch (e) {
            return {};
        }
    }

    init() {
        this.populateCategories();
        this.renderQuizGrid();
        refreshIcons();
    }

    saveStorage() {
        const scoreKey = `quiz_pulse_scores_${this.currentUserId || 'guest'}`;
        localStorage.setItem(scoreKey, JSON.stringify(this.highScores));
        if (this.currentUserId) {
            const userOnly = this.quizzes.filter(q => !this.defaultIds.has(q.id));
            localStorage.setItem(`quiz_pulse_user_quizzes_${this.currentUserId}`, JSON.stringify(userOnly));
        }
    }

    async syncUserQuizzes(user) {
        const syncBadge = document.getElementById('repo-sync-badge');
        this.currentUserId = user ? user.id : null;
        this.highScores = this.loadScoresForUser(this.currentUserId);

        if (!user) {
            // Logged out: strictly show only initial default quizzes
            this.quizzes = this.cloneDefaultQuizzes();
            if (syncBadge) {
                syncBadge.textContent = 'Tampilan Awal (Tamu)';
                syncBadge.className = 'text-[10px] font-mono px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800';
            }
            this.populateCategories();
            this.renderQuizGrid();
            return;
        }

        if (syncBadge) {
            syncBadge.textContent = 'Memuat Cloud...';
            syncBadge.className = 'text-[10px] font-mono px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30';
        }

        let cloudQuizzes = [];
        if (typeof auth !== 'undefined' && auth.client) {
            try {
                const { data, error } = await auth.client
                    .from('quizzes')
                    .select('*')
                    .eq('user_id', user.id);

                if (error) {
                    console.error('Gagal mengambil kuis dari Supabase:', error);
                    const cached = localStorage.getItem(`quiz_pulse_user_quizzes_${user.id}`);
                    cloudQuizzes = cached ? JSON.parse(cached) : [];
                } else {
                    cloudQuizzes = (data || []).map(row => {
                        let parsedQuestions = [];
                        if (Array.isArray(row.questions)) {
                            parsedQuestions = row.questions;
                        } else if (typeof row.questions === 'string') {
                            try { parsedQuestions = JSON.parse(row.questions); } catch (e) { parsedQuestions = []; }
                        }
                        return {
                            id: row.id,
                            user_id: row.user_id,
                            title: row.title || 'Kuis Tanpa Judul',
                            category: (row.category || 'UMUM').toUpperCase(),
                            description: row.description || '',
                            questions: parsedQuestions,
                            isCloud: true
                        };
                    });
                }
            } catch (err) {
                console.error('Supabase fetch error:', err);
                const cached = localStorage.getItem(`quiz_pulse_user_quizzes_${user.id}`);
                cloudQuizzes = cached ? JSON.parse(cached) : [];
            }
        }

        const cloudIds = new Set(cloudQuizzes.map(q => q.id));
        const defaults = this.cloneDefaultQuizzes().filter(dq => !cloudIds.has(dq.id));
        this.quizzes = [...cloudQuizzes, ...defaults];
        this.saveStorage();

        if (syncBadge) {
            const ownerName = typeof auth !== 'undefined' && auth.getDisplayName() ? auth.getDisplayName().slice(0, 14) : 'Akun';
            syncBadge.textContent = `Cloud • ${ownerName} (${cloudQuizzes.length})`;
            syncBadge.className = 'text-[10px] font-mono px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30';
        }

        this.populateCategories();
        this.renderQuizGrid();
    }

    showScreen(screenId) {
        const screens = ['screen-home', 'screen-game', 'screen-result', 'screen-editor', 'screen-multiplayer'];
        screens.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            if (id === screenId) {
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });
    }

    showHome() {
        clearInterval(this.timerInterval);
        sound.stopBgm();
        if (typeof multiplayer !== 'undefined' && multiplayer.activeRoom) {
            multiplayer.cleanupNetwork();
        }
        this.showScreen('screen-home');
        const home = document.getElementById('screen-home');
        if (home) home.className = 'block space-y-10';
        this.renderQuizGrid();
    }

    populateCategories() {
        const select = document.getElementById('category-filter');
        if (!select) return;

        const categories = [...new Set(this.quizzes.map(q => q.category))];
        select.innerHTML = '<option value="ALL">Semua Kategori</option>';
        categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            select.appendChild(opt);
        });
    }

    filterQuizzes() {
        const searchInput = document.getElementById('search-input');
        const categoryFilter = document.getElementById('category-filter');

        const query = searchInput ? searchInput.value.toLowerCase() : '';
        const selectedCategory = categoryFilter ? categoryFilter.value : 'ALL';

        const filtered = this.quizzes.filter(quiz => {
            const matchesSearch = quiz.title.toLowerCase().includes(query) || quiz.description.toLowerCase().includes(query);
            const matchesCat = selectedCategory === 'ALL' || quiz.category === selectedCategory;
            return matchesSearch && matchesCat;
        });

        this.renderQuizGrid(filtered);
    }

    renderQuizGrid(itemsToRender = this.quizzes) {
        const container = document.getElementById('quiz-grid');
        const badge = document.getElementById('quiz-count-badge');
        if (!container) return;

        if (badge) badge.textContent = `${itemsToRender.length} Modul`;
        container.innerHTML = '';

        itemsToRender.forEach(quiz => {
            const highScore = this.highScores[quiz.id] || 0;
            const isDefaultItem = this.defaultIds.has(quiz.id) && !quiz.isCloud;
            const card = document.createElement('div');
            card.className = 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col justify-between space-y-4 hover:border-zinc-400 dark:hover:border-zinc-700 transition shadow-sm';
            card.innerHTML = `
                <div class="space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center space-x-1.5 min-w-0">
                            <span class="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-300 dark:border-zinc-700 uppercase truncate">${escapeHtml(quiz.category)}</span>
                            ${quiz.isCloud
                                ? '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Milik Anda</span>'
                                : '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800/80 text-zinc-500">Bawaan</span>'}
                        </div>
                        ${!isDefaultItem ? `
                        <div class="flex items-center space-x-1 text-zinc-400 dark:text-zinc-500 shrink-0">
                            <button onclick="app.openEditor('${escapeHtml(quiz.id)}')" title="Edit Kuis" class="p-1 hover:text-zinc-900 dark:hover:text-zinc-200 transition"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
                            <button onclick="app.deleteQuiz('${escapeHtml(quiz.id)}')" title="Hapus Kuis" class="p-1 hover:text-rose-600 dark:hover:text-rose-400 transition"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                        </div>` : ''}
                    </div>
                    <h4 class="font-bold text-zinc-900 dark:text-zinc-100 text-base">${escapeHtml(quiz.title)}</h4>
                    <p class="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">${escapeHtml(quiz.description)}</p>
                    <div class="flex items-center justify-between text-[11px] font-mono text-zinc-500 pt-1">
                        <span>${quiz.questions.length} Soal</span>
                        <span>High Score: ${highScore}</span>
                    </div>
                </div>

                <div class="pt-3 border-t border-zinc-200 dark:border-zinc-800/80 space-y-2.5">
                    <button onclick="multiplayer.openHostModal('${escapeHtml(quiz.id)}')"
                        class="w-full py-2 px-3 rounded-lg bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-400 hover:text-white border border-emerald-500/30 text-xs font-bold font-mono transition flex items-center justify-center space-x-2">
                        <i data-lucide="radio" class="w-3.5 h-3.5"></i>
                        <span>QUIZ BARENG (LIVE)</span>
                    </button>

                    <div>
                        <span class="text-[10px] font-mono uppercase text-zinc-500 block mb-1.5">MODE SOLO:</span>
                        <div class="grid grid-cols-3 gap-1.5">
                            <button onclick="app.startGame('${escapeHtml(quiz.id)}', 'kahoot')" class="px-2 py-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-lg text-center transition">
                                <i data-lucide="zap" class="w-3.5 h-3.5 mx-auto mb-1"></i>
                                <span class="text-[10px] font-mono block">Kahoot</span>
                            </button>
                            <button onclick="app.startGame('${escapeHtml(quiz.id)}', 'match')" class="px-2 py-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-lg text-center transition">
                                <i data-lucide="git-merge" class="w-3.5 h-3.5 mx-auto mb-1"></i>
                                <span class="text-[10px] font-mono block">Match</span>
                            </button>
                            <button onclick="app.startGame('${escapeHtml(quiz.id)}', 'memory')" class="px-2 py-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-lg text-center transition">
                                <i data-lucide="grid" class="w-3.5 h-3.5 mx-auto mb-1"></i>
                                <span class="text-[10px] font-mono block">Memory</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;
            container.appendChild(card);
        });

        refreshIcons();
    }

    startGame(quizId, mode) {
        this.activeQuiz = this.quizzes.find(q => q.id === quizId);
        if (!this.activeQuiz) return;

        this.activeMode = mode;
        this.score = 0;
        this.secondsElapsed = 0;
        this.userAnswers = [];

        this.showScreen('screen-game');
        document.getElementById('screen-game').className = 'block space-y-6';

        document.getElementById('game-title').textContent = this.activeQuiz.title;
        document.getElementById('game-mode-badge').textContent = `MODE: ${mode.toUpperCase()}`;
        document.getElementById('game-score').textContent = '0';

        this.startTimer();
        sound.startBgm('race');

        document.getElementById('mode-kahoot').className = 'hidden';
        document.getElementById('mode-match').className = 'hidden';
        document.getElementById('mode-memory').className = 'hidden';

        if (mode === 'kahoot') this.initKahoot();
        else if (mode === 'match') this.initMatch();
        else if (mode === 'memory') this.initMemory();
    }

    startTimer() {
        clearInterval(this.timerInterval);
        const timerEl = document.getElementById('game-timer');
        if (timerEl) timerEl.textContent = '00:00';

        this.timerInterval = setInterval(() => {
            this.secondsElapsed++;
            const m = String(Math.floor(this.secondsElapsed / 60)).padStart(2, '0');
            const s = String(this.secondsElapsed % 60).padStart(2, '0');
            if (timerEl) timerEl.textContent = `${m}:${s}`;
        }, 1000);
    }

    endGame() {
        clearInterval(this.timerInterval);
        sound.stopBgm();
        sound.playVictory();

        this.showScreen('screen-result');
        document.getElementById('screen-result').className = 'block max-w-2xl mx-auto space-y-6';
        document.getElementById('result-score').textContent = this.score;
        document.getElementById('result-time').textContent = `${this.secondsElapsed}s`;

        const currentHigh = this.highScores[this.activeQuiz.id] || 0;
        if (this.score > currentHigh) {
            this.highScores[this.activeQuiz.id] = this.score;
            this.saveStorage();
        }

        const reviewContainer = document.getElementById('result-review-container');
        const reviewList = document.getElementById('review-list');
        if (reviewList) reviewList.innerHTML = '';

        if (this.activeMode === 'kahoot' && this.userAnswers.length > 0 && reviewContainer) {
            reviewContainer.classList.remove('hidden');
            this.userAnswers.forEach((ans, idx) => {
                const isCorrect = ans.selected === ans.correct;
                const div = document.createElement('div');
                div.className = `p-4 rounded-lg border text-xs space-y-1.5 ${isCorrect ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-900/50' : 'bg-rose-50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-900/50'}`;
                div.innerHTML = `
                    <div class="flex items-center justify-between font-mono">
                        <span class="font-bold text-zinc-800 dark:text-zinc-300">Soal #${idx + 1}: ${escapeHtml(ans.qText)}</span>
                        <span class="${isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${isCorrect ? 'BENAR' : 'SALAH'}</span>
                    </div>
                    <p class="text-zinc-600 dark:text-zinc-400">Jawaban Anda: <span class="font-semibold text-zinc-900 dark:text-zinc-200">${escapeHtml(ans.options[ans.selected] || '-')}</span></p>
                    ${!isCorrect ? `<p class="text-emerald-600 dark:text-emerald-400">Jawaban Benar: <span class="font-semibold">${escapeHtml(ans.options[ans.correct])}</span></p>` : ''}
                `;
                reviewList.appendChild(div);
            });
        } else if (reviewContainer) {
            reviewContainer.classList.add('hidden');
        }
    }

    // KAHOOT SOLO
    initKahoot() {
        document.getElementById('mode-kahoot').className = 'block space-y-6';
        this.kahootIndex = 0;
        this.renderKahootQuestion();
    }

    renderKahootQuestion() {
        const q = this.activeQuiz.questions[this.kahootIndex];
        document.getElementById('kahoot-progress').textContent = `Soal ${this.kahootIndex + 1} dari ${this.activeQuiz.questions.length}`;
        document.getElementById('kahoot-question').textContent = q.q;

        const optionsContainer = document.getElementById('kahoot-options');
        if (!optionsContainer) return;
        optionsContainer.innerHTML = '';

        q.options.forEach((opt, idx) => {
            const btn = document.createElement('button');
            btn.className = 'p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left transition font-mono text-sm text-zinc-800 dark:text-zinc-200 flex items-center justify-between group shadow-sm';
            btn.innerHTML = `
                <span>${escapeHtml(opt)}</span>
                <span class="w-6 h-6 rounded border border-zinc-300 dark:border-zinc-700 flex items-center justify-center text-xs text-zinc-500 group-hover:border-zinc-500 dark:group-hover:border-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-zinc-200">${String.fromCharCode(65 + idx)}</span>
            `;
            btn.onclick = () => this.handleKahootAnswer(idx, btn);
            optionsContainer.appendChild(btn);
        });
    }

    handleKahootAnswer(selectedIdx, btnElement) {
        const q = this.activeQuiz.questions[this.kahootIndex];
        const allButtons = document.querySelectorAll('#kahoot-options button');
        allButtons.forEach(b => b.disabled = true);

        this.userAnswers.push({
            qText: q.q,
            options: q.options,
            selected: selectedIdx,
            correct: q.answer
        });

        if (selectedIdx === q.answer) {
            sound.playCorrect();
            btnElement.classList.add('border-emerald-500', 'bg-emerald-500/15');
            this.score += 100;
            document.getElementById('game-score').textContent = this.score;
        } else {
            sound.playWrong();
            btnElement.classList.add('border-rose-500', 'bg-rose-500/15');
            if (allButtons[q.answer]) {
                allButtons[q.answer].classList.add('border-emerald-500', 'bg-emerald-500/10');
            }
        }

        setTimeout(() => {
            this.kahootIndex++;
            if (this.kahootIndex < this.activeQuiz.questions.length) {
                this.renderKahootQuestion();
            } else {
                this.endGame();
            }
        }, 1200);
    }

    // MATCH SOLO
    initMatch() {
        document.getElementById('mode-match').className = 'block space-y-4';
        this.matchSelectedLeft = null;
        this.matchSelectedRight = null;
        this.matchPairsCount = 0;

        const questions = [...this.activeQuiz.questions];
        document.getElementById('match-status-pair').textContent = `0 / ${questions.length} Pasangan`;

        const leftCol = document.getElementById('match-left-column');
        const rightCol = document.getElementById('match-right-column');
        if (!leftCol || !rightCol) return;
        leftCol.innerHTML = '';
        rightCol.innerHTML = '';

        const leftItems = questions.map((q, idx) => ({ id: idx, text: q.q }));
        const rightItems = questions.map((q, idx) => ({ id: idx, text: q.options[q.answer] })).sort(() => Math.random() - 0.5);

        leftItems.forEach(item => {
            const div = document.createElement('div');
            div.className = 'p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer hover:border-zinc-400 dark:hover:border-zinc-700 transition match-left-item shadow-sm';
            div.dataset.id = item.id;
            div.textContent = item.text;
            div.onclick = () => this.selectMatchItem(div, 'left');
            leftCol.appendChild(div);
        });

        rightItems.forEach(item => {
            const div = document.createElement('div');
            div.className = 'p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer hover:border-zinc-400 dark:hover:border-zinc-700 transition match-right-item shadow-sm';
            div.dataset.id = item.id;
            div.textContent = item.text;
            div.onclick = () => this.selectMatchItem(div, 'right');
            rightCol.appendChild(div);
        });
    }

    selectMatchItem(element, side) {
        if (element.classList.contains('opacity-40')) return;

        sound.playFlip();

        if (side === 'left') {
            document.querySelectorAll('.match-left-item').forEach(el => el.classList.remove('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800'));
            element.classList.add('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800');
            this.matchSelectedLeft = element;
        } else {
            document.querySelectorAll('.match-right-item').forEach(el => el.classList.remove('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800'));
            element.classList.add('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800');
            this.matchSelectedRight = element;
        }

        if (this.matchSelectedLeft && this.matchSelectedRight) {
            if (this.matchSelectedLeft.dataset.id === this.matchSelectedRight.dataset.id) {
                sound.playCorrect();
                this.matchSelectedLeft.className = 'p-4 rounded-lg bg-zinc-100 dark:bg-zinc-950 border border-emerald-500/50 text-emerald-600 dark:text-emerald-400 text-xs opacity-40 pointer-events-none';
                this.matchSelectedRight.className = 'p-4 rounded-lg bg-zinc-100 dark:bg-zinc-950 border border-emerald-500/50 text-emerald-600 dark:text-emerald-400 text-xs opacity-40 pointer-events-none';
                this.matchPairsCount++;
                this.score += 150;
                document.getElementById('game-score').textContent = this.score;
                document.getElementById('match-status-pair').textContent = `${this.matchPairsCount} / ${this.activeQuiz.questions.length} Pasangan`;

                this.matchSelectedLeft = null;
                this.matchSelectedRight = null;

                if (this.matchPairsCount === this.activeQuiz.questions.length) {
                    setTimeout(() => this.endGame(), 800);
                }
            } else {
                sound.playWrong();
                const l = this.matchSelectedLeft;
                const r = this.matchSelectedRight;
                l.classList.add('border-rose-500');
                r.classList.add('border-rose-500');
                setTimeout(() => {
                    l.classList.remove('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800', 'border-rose-500');
                    r.classList.remove('border-zinc-900', 'dark:border-zinc-100', 'bg-zinc-100', 'dark:bg-zinc-800', 'border-rose-500');
                }, 600);
                this.matchSelectedLeft = null;
                this.matchSelectedRight = null;
            }
        }
    }

    // MEMORY CARD SOLO
    initMemory() {
        document.getElementById('mode-memory').className = 'block space-y-4';
        this.flippedCards = [];
        this.matchedPairs = 0;
        this.memoryMoves = 0;

        const container = document.getElementById('memory-grid');
        if (!container) return;
        container.innerHTML = '';

        let cardsData = [];
        this.activeQuiz.questions.forEach((q, idx) => {
            cardsData.push({ pairId: idx, text: q.q, type: 'SOAL' });
            cardsData.push({ pairId: idx, text: q.options[q.answer], type: 'JAWABAN' });
        });

        cardsData.sort(() => Math.random() - 0.5);
        this.memoryCards = cardsData;

        document.getElementById('memory-stats').textContent = `Langkah: 0 | Pasangan: 0/${this.activeQuiz.questions.length}`;

        cardsData.forEach((item, index) => {
            const card = document.createElement('div');
            card.className = 'h-28 perspective-1000 cursor-pointer';
            card.innerHTML = `
                <div class="card-inner relative w-full h-full duration-300 transform-style-3d border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-900 hover:border-zinc-400 dark:hover:border-zinc-700 shadow-sm">
                    <div class="card-front absolute inset-0 backface-hidden flex flex-col items-center justify-center p-2 text-center text-zinc-400 dark:text-zinc-600 font-mono text-xs">
                        <i data-lucide="help-circle" class="w-5 h-5 mb-1 opacity-50"></i>
                        <span>PULSE</span>
                    </div>
                    <div class="card-back absolute inset-0 backface-hidden rotate-y-180 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-xl p-3 flex flex-col justify-between text-xs text-zinc-800 dark:text-zinc-200">
                        <span class="text-[9px] font-mono text-zinc-500 uppercase">${item.type}</span>
                        <p class="text-[11px] font-mono line-clamp-3 leading-snug">${escapeHtml(item.text)}</p>
                    </div>
                </div>
            `;
            card.onclick = () => this.flipMemoryCard(card, index);
            container.appendChild(card);
        });

        refreshIcons();
    }

    flipMemoryCard(cardElement, index) {
        const inner = cardElement.querySelector('.card-inner');
        if (inner.classList.contains('rotate-y-180') || this.flippedCards.length >= 2) return;

        sound.playFlip();
        inner.classList.add('rotate-y-180');
        this.flippedCards.push({ cardElement, index, data: this.memoryCards[index] });

        if (this.flippedCards.length === 2) {
            this.memoryMoves++;
            document.getElementById('memory-stats').textContent = `Langkah: ${this.memoryMoves} | Pasangan: ${this.matchedPairs}/${this.activeQuiz.questions.length}`;

            const [c1, c2] = this.flippedCards;
            if (c1.data.pairId === c2.data.pairId && c1.index !== c2.index) {
                sound.playCorrect();
                this.score += 200;
                document.getElementById('game-score').textContent = this.score;
                this.matchedPairs++;
                this.flippedCards = [];

                document.getElementById('memory-stats').textContent = `Langkah: ${this.memoryMoves} | Pasangan: ${this.matchedPairs}/${this.activeQuiz.questions.length}`;

                if (this.matchedPairs === this.activeQuiz.questions.length) {
                    setTimeout(() => this.endGame(), 800);
                }
            } else {
                sound.playWrong();
                setTimeout(() => {
                    c1.cardElement.querySelector('.card-inner').classList.remove('rotate-y-180');
                    c2.cardElement.querySelector('.card-inner').classList.remove('rotate-y-180');
                    this.flippedCards = [];
                }, 1000);
            }
        }
    }

    // AI GENERATOR MODAL HANDLERS
    openAiModal() {
        if (typeof auth !== 'undefined' && !auth.requireLogin('AI Generator')) return;
        const modal = document.getElementById('ai-modal');
        if (modal) modal.classList.remove('hidden');
    }

    closeAiModal() {
        const modal = document.getElementById('ai-modal');
        if (modal) modal.classList.add('hidden');
    }

    async generateQuizWithAI() {
        if (typeof auth !== 'undefined' && !auth.requireLogin('AI Generator')) return;
        const promptText = document.getElementById('ai-prompt').value.trim();
        const count = document.getElementById('ai-count').value;
        const difficulty = document.getElementById('ai-difficulty').value;
        const btn = document.getElementById('ai-submit-btn');

        if (!promptText) {
            alert('Masukkan topik/prompt soal kuis!');
            return;
        }

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader" class="w-3.5 h-3.5 animate-spin"></i><span>Membuat Soal...</span>`;
            refreshIcons();
        }

        try {
            const res = await fetch('/api/generate-quiz', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ promptText, count, difficulty })
            });

            const quizData = await res.json();

            if (quizData.error) {
                alert('Error: ' + quizData.error);
                return;
            }

            this.closeAiModal();
            this.openEditor();
            this._isAiDraft = true;

            document.getElementById('quiz-title-input').value = quizData.title || 'Kuis AI Generated';
            document.getElementById('quiz-category-input').value = (quizData.category || 'AI GENERATED').toUpperCase();
            document.getElementById('quiz-desc-input').value = quizData.description || 'Kuis yang dibuat otomatis via Gemini AI.';

            const container = document.getElementById('questions-builder-container');
            if (container) {
                container.innerHTML = '';
                quizData.questions.forEach(q => this.addQuestionField(q));
            }

            sound.playPowerUp();
            alert('Soal kuis berhasil di-generate via AI!');
        } catch (err) {
            console.error(err);
            alert('Gagal menggenerate kuis via AI. Pastikan server proxy aktif.');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="sparkles" class="w-3.5 h-3.5"></i><span>Generate Kuis</span>`;
                refreshIcons();
            }
        }
    }

    // QUIZ EDITOR ENGINE
    openEditor(quizId = null) {
        if (typeof auth !== 'undefined' && !auth.requireLogin('Buat Kuis')) {
            return;
        }
        this._isAiDraft = false;
        sound.stopBgm();
        this.showScreen('screen-editor');
        document.getElementById('screen-editor').className = 'block max-w-3xl mx-auto space-y-6';

        const container = document.getElementById('questions-builder-container');
        if (!container) return;
        container.innerHTML = '';

        if (quizId) {
            const quiz = this.quizzes.find(q => q.id === quizId);
            document.getElementById('editor-screen-title').textContent = 'Edit Modul Kuis';
            document.getElementById('edit-quiz-id').value = quiz.id;
            document.getElementById('quiz-title-input').value = quiz.title;
            document.getElementById('quiz-category-input').value = quiz.category;
            document.getElementById('quiz-desc-input').value = quiz.description;

            quiz.questions.forEach(q => this.addQuestionField(q));
        } else {
            document.getElementById('editor-screen-title').textContent = 'Buat Modul Kuis Baru';
            document.getElementById('quiz-form').reset();
            document.getElementById('edit-quiz-id').value = '';
            this.addQuestionField();
        }
    }

    addQuestionField(qData = null) {
        const container = document.getElementById('questions-builder-container');
        if (!container) return;
        const idx = container.children.length;

        const qBlock = document.createElement('div');
        qBlock.className = 'p-4 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg space-y-3 question-block shadow-sm';
        qBlock.innerHTML = `
            <div class="flex items-center justify-between">
                <span class="text-xs font-mono text-zinc-500 dark:text-zinc-400">Soal #${idx + 1}</span>
                <button type="button" onclick="this.closest('.question-block').remove()" class="text-zinc-400 hover:text-rose-500 text-xs"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
            <input type="text" required placeholder="Tuliskan Pertanyaan..." class="q-text w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-500" value="${qData ? escapeHtml(qData.q) : ''}">

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="text" required placeholder="Opsi A" class="opt-0 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100" value="${qData ? escapeHtml(qData.options[0]) : ''}">
                <input type="text" required placeholder="Opsi B" class="opt-1 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100" value="${qData ? escapeHtml(qData.options[1]) : ''}">
                <input type="text" required placeholder="Opsi C" class="opt-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100" value="${qData ? escapeHtml(qData.options[2]) : ''}">
                <input type="text" required placeholder="Opsi D" class="opt-3 bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 rounded px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100" value="${qData ? escapeHtml(qData.options[3]) : ''}">
            </div>

            <div class="flex items-center space-x-2 pt-1">
                <span class="text-[11px] font-mono text-zinc-500">Jawaban Benar:</span>
                <select class="ans-index bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 rounded px-2 py-1">
                    <option value="0" ${qData && qData.answer === 0 ? 'selected' : ''}>Opsi A</option>
                    <option value="1" ${qData && qData.answer === 1 ? 'selected' : ''}>Opsi B</option>
                    <option value="2" ${qData && qData.answer === 2 ? 'selected' : ''}>Opsi C</option>
                    <option value="3" ${qData && qData.answer === 3 ? 'selected' : ''}>Opsi D</option>
                </select>
            </div>
        `;
        container.appendChild(qBlock);
        refreshIcons();
    }

    async saveQuiz(e) {
        e.preventDefault();
        if (typeof auth === 'undefined' || !auth.requireLogin('Buat Kuis') || !this.currentUserId || !auth.client) {
            return;
        }

        const editId = document.getElementById('edit-quiz-id').value;
        const title = document.getElementById('quiz-title-input').value;
        const category = document.getElementById('quiz-category-input').value.toUpperCase();
        const description = document.getElementById('quiz-desc-input').value;

        const qBlocks = document.querySelectorAll('.question-block');
        const questions = [];

        qBlocks.forEach(b => {
            questions.push({
                q: b.querySelector('.q-text').value,
                options: [
                    b.querySelector('.opt-0').value,
                    b.querySelector('.opt-1').value,
                    b.querySelector('.opt-2').value,
                    b.querySelector('.opt-3').value,
                ],
                answer: parseInt(b.querySelector('.ans-index').value, 10)
            });
        });

        if (questions.length === 0) {
            alert('Tambahkan minimal 1 soal.');
            return;
        }

        const quizId = editId || `${this._isAiDraft ? 'q-ai-' : 'q-'}${Date.now()}`;
        const payload = {
            id: quizId,
            user_id: this.currentUserId,
            title,
            category,
            description,
            questions
        };

        const { error } = await auth.client
            .from('quizzes')
            .upsert(payload, { onConflict: 'id' });

        if (error) {
            alert('Gagal menyimpan kuis ke Supabase: ' + error.message);
            return;
        }

        const savedQuiz = { ...payload, isCloud: true };
        if (editId) {
            const idx = this.quizzes.findIndex(q => q.id === editId);
            if (idx !== -1) this.quizzes[idx] = savedQuiz;
            else this.quizzes.unshift(savedQuiz);
        } else {
            this.quizzes.unshift(savedQuiz);
        }

        this._isAiDraft = false;
        sound.playPowerUp();
        this.saveStorage();
        this.populateCategories();
        this.showHome();
    }

    async deleteQuiz(quizId) {
        const target = this.quizzes.find(q => q.id === quizId);
        if (!target || (this.defaultIds.has(quizId) && !target.isCloud)) {
            alert('Kuis bawaan awal tidak dapat dihapus.');
            return;
        }
        if (!this.currentUserId || typeof auth === 'undefined' || !auth.client) {
            alert('Silakan Login Google untuk menghapus kuis pribadi Anda.');
            return;
        }
        if (confirm('Hapus modul kuis ini dari akun Anda?')) {
            const { error } = await auth.client
                .from('quizzes')
                .delete()
                .eq('id', quizId)
                .eq('user_id', this.currentUserId);

            if (error) {
                alert('Gagal menghapus kuis dari Supabase: ' + error.message);
                return;
            }

            this.quizzes = this.quizzes.filter(q => q.id !== quizId);
            delete this.highScores[quizId];
            this.saveStorage();
            this.populateCategories();
            this.renderQuizGrid();
        }
    }

    exportJSON() {
        if (typeof auth !== 'undefined' && !auth.requireLogin('Ekspor JSON')) return;
        const blob = new Blob([JSON.stringify(this.quizzes, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `quiz-app-export-${Date.now()}.json`;
        a.click();
    }

    triggerImport() {
        if (typeof auth !== 'undefined' && !auth.requireLogin('Impor JSON')) return;
        const inp = document.getElementById('import-file');
        if (inp) inp.click();
    }

    importJSON(e) {
        const file = e.target.files[0];
        if (!file) return;

        if (typeof auth === 'undefined' || !auth.requireLogin('Impor JSON') || !this.currentUserId || !auth.client) {
            e.target.value = '';
            return;
        }

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const imported = JSON.parse(event.target.result);
                if (Array.isArray(imported)) {
                    const rows = imported
                        .filter(q => q && q.title && Array.isArray(q.questions))
                        .map((q, i) => ({
                            id: (q.id && !this.defaultIds.has(q.id)) ? String(q.id) : `q-${Date.now()}-${i}`,
                            user_id: this.currentUserId,
                            title: String(q.title),
                            category: String(q.category || 'IMPOR').toUpperCase(),
                            description: String(q.description || ''),
                            questions: q.questions
                        }));

                    if (rows.length > 0) {
                        const { error } = await auth.client
                            .from('quizzes')
                            .upsert(rows, { onConflict: 'id' });
                        if (error) {
                            alert('Gagal mengimpor kuis ke Supabase: ' + error.message);
                            return;
                        }
                    }

                    await this.syncUserQuizzes(auth.user);
                    sound.playPowerUp();
                    alert(`${rows.length} modul kuis berhasil diimpor ke akun Anda!`);
                }
            } catch (err) {
                alert('Format JSON tidak valid.');
            }
        };
        reader.readAsText(file);
    }
}

// =========================================================
// MULTIPLAYER LIVE QUIZ ENGINE (QUIZIZZ STYLE - WEBRTC + BROADCASTCHANNEL)
// =========================================================
class MultiplayerEngine {
    constructor() {
        this.activeRoom = null;
        this.role = null; // 'host' | 'player'
        this.playerId = 'p-' + Math.random().toString(36).slice(2, 10);
        this.playerName = '';
        this.peer = null;
        this.hostConnections = new Map(); // peerId -> DataConnection (Host side)
        this.playerConn = null; // DataConnection to Host (Player side)
        this.bc = null; // BroadcastChannel fallback for local tabs

        // Host authoritative state
        this.hostQuiz = null;
        this.durationSec = 120;
        this.shuffleQuestions = true;
        this.players = new Map(); // playerId -> { id, name, score, correctCount, answeredCount, streak, finished, finishTimeMs, avatarColor }
        this.raceStatus = 'lobby'; // 'lobby' | 'countdown' | 'active' | 'ended'
        this.raceEndAt = 0;
        this.raceStartAt = 0;
        this.raceTimer = null;
        this.countdownTimer = null;

        // Player local race state
        this.raceQuestions = [];
        this.currentQIndex = 0;
        this.questionShownAt = 0;
        this.localScore = 0;
        this.localStreak = 0;
        this.localAnswers = [];
        this.latestLeaderboard = [];
        this.joinTimeout = null;
        this.lastTickSecond = -1;
    }

    generateRoomCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = '';
        for (let i = 0; i < 6; i++) {
            code += chars[Math.floor(Math.random() * chars.length)];
        }
        return code;
    }

    randomAvatarColor(seedStr) {
        const colors = [
            'bg-emerald-500', 'bg-amber-500', 'bg-sky-500',
            'bg-violet-500', 'bg-rose-500', 'bg-teal-500'
        ];
        let sum = 0;
        for (let i = 0; i < seedStr.length; i++) sum += seedStr.charCodeAt(i);
        return colors[sum % colors.length];
    }

    // Modal controls
    openHostModal(quizId) {
        if (typeof auth !== 'undefined' && !auth.requireLogin('Quiz Bareng (Live)')) return;
        const quiz = app.quizzes.find(q => q.id === quizId);
        if (!quiz) return;
        document.getElementById('host-quiz-id').value = quiz.id;
        document.getElementById('host-quiz-name').textContent = `${quiz.title} (${quiz.questions.length} Soal)`;
        document.getElementById('host-modal').classList.remove('hidden');
    }

    closeHostModal() {
        document.getElementById('host-modal').classList.add('hidden');
    }

    openJoinModal(prefillCode = '') {
        const modal = document.getElementById('join-modal');
        const pinInput = document.getElementById('modal-join-pin');
        const nameInput = document.getElementById('modal-join-name');
        if (pinInput && prefillCode) pinInput.value = prefillCode.toUpperCase();
        if (nameInput && !nameInput.value) {
            const loggedName = typeof auth !== 'undefined' ? auth.getDisplayName() : '';
            const savedGuest = localStorage.getItem('quiz_pulse_guest_name') || '';
            if (loggedName) nameInput.value = loggedName.slice(0, 18);
            else if (savedGuest) nameInput.value = savedGuest.slice(0, 18);
        }
        if (modal) modal.classList.remove('hidden');
        if (prefillCode && nameInput && typeof nameInput.focus === 'function') {
            setTimeout(() => nameInput.focus(), 50);
        }
    }

    closeJoinModal() {
        document.getElementById('join-modal').classList.add('hidden');
    }

    quickJoin(e) {
        e.preventDefault();
        const pin = document.getElementById('home-join-pin').value.trim().toUpperCase();
        const name = document.getElementById('home-join-name').value.trim();
        if (!pin || pin.length < 4) {
            alert('Masukkan Kode Room yang valid!');
            return;
        }
        if (!name) {
            alert('Buat nama Anda terlebih dahulu sebelum bergabung ke room!');
            return;
        }
        this.joinRoom(pin, name);
    }

    joinFromModal(e) {
        e.preventDefault();
        const pin = document.getElementById('modal-join-pin').value.trim().toUpperCase();
        const name = document.getElementById('modal-join-name').value.trim();
        if (!pin || pin.length < 4) {
            alert('Masukkan Kode Room yang valid!');
            return;
        }
        if (!name) {
            alert('Buat nama Anda terlebih dahulu sebelum bergabung ke room!');
            return;
        }
        this.closeJoinModal();
        this.joinRoom(pin, name);
    }

    // =========================================================
    // HOST: CREATE ROOM
    // =========================================================
    createRoom(e) {
        e.preventDefault();
        if (typeof auth !== 'undefined' && !auth.requireLogin('Quiz Bareng (Live)')) return;
        const quizId = document.getElementById('host-quiz-id').value;
        const hostName = document.getElementById('host-name-input').value.trim() || 'Host';
        const durationSec = parseInt(document.getElementById('host-duration-select').value, 10) || 120;
        const shuffle = document.getElementById('host-shuffle-input').checked;

        const baseQuiz = app.quizzes.find(q => q.id === quizId);
        if (!baseQuiz) return;

        this.closeHostModal();
        this.cleanupNetwork();

        this.role = 'host';
        this.playerName = hostName;
        this.activeRoom = this.generateRoomCode();
        this.durationSec = durationSec;
        this.shuffleQuestions = shuffle;
        this.players.clear();
        this.raceStatus = 'lobby';
        this.latestLeaderboard = [];

        // Deep copy quiz
        const clonedQuestions = baseQuiz.questions.map(q => ({
            q: q.q,
            options: [...q.options],
            answer: q.answer
        }));
        if (shuffle) {
            clonedQuestions.sort(() => Math.random() - 0.5);
        }
        this.hostQuiz = {
            id: baseQuiz.id,
            title: baseQuiz.title,
            category: baseQuiz.category,
            questions: clonedQuestions
        };

        this._setupHostTransport();
        this._showMpSubView('mp-lobby');
        this._renderLobby();
        sound.playJoin();
        sound.startBgm('lobby');
    }

    _setupHostTransport() {
        const roomCode = this.activeRoom;
        const connBadge = document.getElementById('mp-conn-badge');
        if (connBadge) connBadge.textContent = 'Menyiapkan WebRTC...';

        // 1. Local BroadcastChannel (instant cross-tab)
        if (typeof BroadcastChannel !== 'undefined') {
            this.bc = new BroadcastChannel(`quizpulse_room_${roomCode}`);
            this.bc.onmessage = (ev) => {
                if (ev && ev.data) {
                    this._hostHandleMessage(ev.data, null);
                }
            };
        }

        // 2. PeerJS WebRTC (cross-device over internet)
        if (typeof Peer !== 'undefined') {
            try {
                this.peer = new Peer(`quizpulse-room-${roomCode}`);
                this.peer.on('open', () => {
                    if (connBadge) connBadge.textContent = 'Online (WebRTC + Lokal)';
                });
                this.peer.on('connection', (conn) => {
                    this.hostConnections.set(conn.peer, conn);
                    conn.on('data', (data) => this._hostHandleMessage(data, conn));
                    conn.on('close', () => {
                        this.hostConnections.delete(conn.peer);
                    });
                });
                this.peer.on('error', () => {
                    if (connBadge) connBadge.textContent = 'Mode Tab Lokal';
                });
            } catch (err) {
                if (connBadge) connBadge.textContent = 'Mode Tab Lokal';
            }
        } else if (connBadge) {
            connBadge.textContent = 'Mode Tab Lokal';
        }
    }

    _hostBroadcast(msg) {
        if (this.bc) {
            try { this.bc.postMessage(msg); } catch (e) {}
        }
        this.hostConnections.forEach(conn => {
            if (conn.open) {
                try { conn.send(msg); } catch (e) {}
            }
        });
    }

    _hostSendTo(conn, msg) {
        if (conn && conn.open) {
            try { conn.send(msg); } catch (e) {}
        }
        if (this.bc) {
            try { this.bc.postMessage(msg); } catch (e) {}
        }
    }

    _hostHandleMessage(msg, conn) {
        if (!msg || !msg.type) return;

        if (msg.type === 'HELLO') {
            const pId = msg.playerId;
            const rawName = String(msg.name || '').trim().slice(0, 18);
            const pName = rawName || 'Tamu';
            const isGuest = msg.isGuest !== false;
            if (!this.players.has(pId)) {
                this.players.set(pId, {
                    id: pId,
                    name: pName,
                    isGuest,
                    score: 0,
                    correctCount: 0,
                    answeredCount: 0,
                    streak: 0,
                    finished: false,
                    finishTimeMs: null,
                    avatarColor: this.randomAvatarColor(pId + pName)
                });
                sound.playJoin();
            } else {
                const existing = this.players.get(pId);
                existing.name = pName;
                existing.isGuest = isGuest;
            }

            const playersArr = this._getSortedLeaderboard();
            this._hostSendTo(conn, {
                type: 'WELCOME',
                targetPlayerId: pId,
                roomCode: this.activeRoom,
                hostName: this.playerName,
                quizTitle: this.hostQuiz.title,
                questionCount: this.hostQuiz.questions.length,
                durationSec: this.durationSec,
                raceStatus: this.raceStatus,
                players: playersArr,
                // Late join while active
                questions: this.raceStatus === 'active' ? this.hostQuiz.questions : null,
                raceStartAt: this.raceStartAt,
                raceEndAt: this.raceEndAt
            });

            this._hostBroadcast({
                type: 'LOBBY_SYNC',
                players: playersArr
            });
            this._renderLobby();
        } else if (msg.type === 'LEAVE') {
            if (this.players.has(msg.playerId)) {
                this.players.delete(msg.playerId);
                const playersArr = this._getSortedLeaderboard();
                this._hostBroadcast({ type: 'LOBBY_SYNC', players: playersArr });
                if (this.raceStatus === 'lobby') this._renderLobby();
                else if (this.raceStatus === 'active') this._renderHostLiveBoard();
            }
        } else if (msg.type === 'SUBMIT_ANSWER') {
            if (this.raceStatus !== 'active') return;
            const player = this.players.get(msg.playerId);
            if (!player || player.finished) return;

            const q = this.hostQuiz.questions[msg.qIndex];
            if (!q) return;

            // Avoid double-counting same question index
            if (msg.qIndex < player.answeredCount) return;

            const isCorrect = msg.selectedIdx === q.answer;
            player.answeredCount = msg.qIndex + 1;

            if (isCorrect) {
                player.correctCount++;
                player.streak++;
                const qTime = Math.min(20000, Math.max(0, Number(msg.questionTimeMs) || 5000));
                const speedBonus = Math.round(80 * (1 - qTime / 20000));
                const streakBonus = player.streak >= 2 ? 20 * Math.min(player.streak - 1, 5) : 0;
                player.score += 100 + speedBonus + streakBonus;
            } else {
                player.streak = 0;
            }

            if (player.answeredCount >= this.hostQuiz.questions.length) {
                player.finished = true;
                player.finishTimeMs = Math.max(0, Date.now() - this.raceStartAt);
            }

            const leaderboard = this._getSortedLeaderboard();
            this.latestLeaderboard = leaderboard;

            this._hostBroadcast({
                type: 'LEADERBOARD_SYNC',
                leaderboard
            });
            this._renderHostLiveBoard();

            // Auto-end race if every joined player has finished
            if (this.players.size > 0 && [...this.players.values()].every(p => p.finished)) {
                setTimeout(() => {
                    if (this.raceStatus === 'active') this.hostEndQuiz();
                }, 900);
            }
        }
    }

    _getSortedLeaderboard() {
        return [...this.players.values()].sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
            const aTime = a.finishTimeMs ?? Number.MAX_SAFE_INTEGER;
            const bTime = b.finishTimeMs ?? Number.MAX_SAFE_INTEGER;
            return aTime - bTime;
        });
    }

    hostStartQuiz() {
        if (this.role !== 'host') return;
        if (this.players.size === 0) {
            alert('Belum ada peserta yang masuk ke lobby! Bagikan Kode Room kepada peserta terlebih dahulu.');
            return;
        }

        // Reset player scores
        this.players.forEach(p => {
            p.score = 0;
            p.correctCount = 0;
            p.answeredCount = 0;
            p.streak = 0;
            p.finished = false;
            p.finishTimeMs = null;
        });

        this.raceStatus = 'countdown';
        const countdownStart = Date.now();
        this.raceStartAt = countdownStart + 3300;
        this.raceEndAt = this.raceStartAt + this.durationSec * 1000;

        this._hostBroadcast({
            type: 'START_RACE',
            questions: this.hostQuiz.questions,
            raceStartAt: this.raceStartAt,
            raceEndAt: this.raceEndAt,
            durationSec: this.durationSec,
            leaderboard: this._getSortedLeaderboard()
        });

        this._runCountdown(() => {
            this.raceStatus = 'active';
            this._showMpSubView('mp-host-live');
            this._renderHostLiveBoard();
            this._startRaceClock('mp-host-timer', () => this.hostEndQuiz());
            sound.startBgm('race');
        });
    }

    hostEndQuiz() {
        if (this.role !== 'host' || this.raceStatus === 'ended') return;
        clearInterval(this.raceTimer);
        clearInterval(this.countdownTimer);
        this.raceStatus = 'ended';

        const finalLeaderboard = this._getSortedLeaderboard();
        this.latestLeaderboard = finalLeaderboard;

        this._hostBroadcast({
            type: 'RACE_ENDED',
            leaderboard: finalLeaderboard
        });

        sound.stopBgm();
        sound.playVictory();
        this._renderPodium(finalLeaderboard);
    }

    hostBackToLobby() {
        if (this.role !== 'host') return;
        this.raceStatus = 'lobby';
        this.players.forEach(p => {
            p.score = 0;
            p.correctCount = 0;
            p.answeredCount = 0;
            p.streak = 0;
            p.finished = false;
            p.finishTimeMs = null;
        });
        const playersArr = this._getSortedLeaderboard();
        this._hostBroadcast({
            type: 'BACK_TO_LOBBY',
            players: playersArr
        });
        this._showMpSubView('mp-lobby');
        this._renderLobby();
        sound.startBgm('lobby');
    }

    // =========================================================
    // PLAYER: JOIN ROOM
    // =========================================================
    joinRoom(roomCode, nickname) {
        const cleanCode = String(roomCode || '').trim().toUpperCase();
        const cleanName = String(nickname || '').trim().slice(0, 18);
        if (!cleanCode || cleanCode.length < 4) {
            alert('Masukkan Kode Room yang valid!');
            return;
        }
        if (!cleanName) {
            alert('Buat nama Anda terlebih dahulu sebelum bergabung ke room!');
            this.openJoinModal(cleanCode);
            return;
        }

        const isGuest = !(typeof auth !== 'undefined' && auth.user);
        if (isGuest) {
            localStorage.setItem('quiz_pulse_guest_name', cleanName);
        }

        this.cleanupNetwork();
        this.role = 'player';
        this.activeRoom = cleanCode;
        this.playerName = cleanName;
        this.raceStatus = 'lobby';
        this.latestLeaderboard = [];
        let welcomed = false;

        this._showMpSubView('mp-lobby');
        document.getElementById('mp-room-code').textContent = this.activeRoom;
        document.getElementById('mp-lobby-title').textContent = 'Menghubungkan ke Room...';
        document.getElementById('mp-lobby-meta').textContent = 'Mencari host di jaringan...';
        document.getElementById('mp-role-badge').textContent = isGuest ? 'PESERTA TAMU' : 'PESERTA';
        document.getElementById('mp-conn-badge').textContent = 'Menghubungkan...';
        document.getElementById('mp-host-controls').classList.add('hidden');
        document.getElementById('mp-player-wait').classList.remove('hidden');

        const sendHello = () => {
            const payload = { type: 'HELLO', playerId: this.playerId, name: this.playerName, isGuest };
            if (this.bc) {
                try { this.bc.postMessage(payload); } catch (e) {}
            }
            if (this.playerConn && this.playerConn.open) {
                try { this.playerConn.send(payload); } catch (e) {}
            }
        };

        const handleIncoming = (data) => {
            if (!data || !data.type) return;
            if (data.type === 'WELCOME') {
                if (data.targetPlayerId && data.targetPlayerId !== this.playerId) return;
                welcomed = true;
                clearTimeout(this.joinTimeout);
            }
            this._playerHandleMessage(data);
        };

        // 1. BroadcastChannel
        if (typeof BroadcastChannel !== 'undefined') {
            this.bc = new BroadcastChannel(`quizpulse_room_${this.activeRoom}`);
            this.bc.onmessage = (ev) => handleIncoming(ev.data);
            setTimeout(() => sendHello(), 50);
        }

        // 2. PeerJS WebRTC
        if (typeof Peer !== 'undefined') {
            try {
                this.peer = new Peer();
                this.peer.on('open', () => {
                    const conn = this.peer.connect(`quizpulse-room-${this.activeRoom}`, { reliable: true });
                    this.playerConn = conn;
                    conn.on('open', () => {
                        const badge = document.getElementById('mp-conn-badge');
                        if (badge) badge.textContent = 'Terhubung (WebRTC)';
                        sendHello();
                    });
                    conn.on('data', (data) => handleIncoming(data));
                    conn.on('close', () => {
                        if (this.raceStatus !== 'ended') {
                            const badge = document.getElementById('mp-conn-badge');
                            if (badge) badge.textContent = 'Koneksi Terputus';
                        }
                    });
                });
                this.peer.on('error', () => {
                    if (!welcomed) {
                        const badge = document.getElementById('mp-conn-badge');
                        if (badge) badge.textContent = 'Mencoba Tab Lokal...';
                    }
                });
            } catch (e) {}
        }

        this.joinTimeout = setTimeout(() => {
            if (!welcomed && this.activeRoom) {
                alert(`Room "${this.activeRoom}" tidak ditemukan atau Host belum membuka room.`);
                app.showHome();
            }
        }, 9000);
    }

    _playerSendToHost(msg) {
        if (this.playerConn && this.playerConn.open) {
            try { this.playerConn.send(msg); } catch (e) {}
        } else if (this.bc) {
            try { this.bc.postMessage(msg); } catch (e) {}
        }
    }

    _playerHandleMessage(msg) {
        if (!msg || !msg.type) return;

        if (msg.type === 'WELCOME') {
            this.hostQuiz = { title: msg.quizTitle, questionCount: msg.questionCount };
            this.durationSec = msg.durationSec;
            this.latestLeaderboard = msg.players || [];

            const badge = document.getElementById('mp-conn-badge');
            if (badge && badge.textContent.includes('Menghubungkan')) {
                badge.textContent = 'Terhubung (Lokal)';
            }

            document.getElementById('mp-lobby-title').textContent = msg.quizTitle;
            document.getElementById('mp-lobby-meta').textContent = `${msg.questionCount} Soal • Durasi ${this._formatClock(msg.durationSec)} • Host: ${msg.hostName}`;

            sound.playJoin();
            sound.startBgm('lobby');
            this._renderLobbyPlayers(this.latestLeaderboard);

            if (msg.raceStatus === 'active' && msg.questions) {
                this._beginPlayerRace(msg.questions, msg.raceStartAt, msg.raceEndAt);
            }
        } else if (msg.type === 'LOBBY_SYNC') {
            this.latestLeaderboard = msg.players || [];
            if (this.raceStatus === 'lobby') {
                this._renderLobbyPlayers(this.latestLeaderboard);
            }
        } else if (msg.type === 'START_RACE') {
            this.latestLeaderboard = msg.leaderboard || [];
            this.raceStartAt = msg.raceStartAt;
            this.raceEndAt = msg.raceEndAt;
            this.raceStatus = 'countdown';

            this._runCountdown(() => {
                this._beginPlayerRace(msg.questions, msg.raceStartAt, msg.raceEndAt);
            });
        } else if (msg.type === 'LEADERBOARD_SYNC') {
            this.latestLeaderboard = msg.leaderboard || [];
            this._renderPlayerRaceLeaderboard();
        } else if (msg.type === 'RACE_ENDED') {
            clearInterval(this.raceTimer);
            clearInterval(this.countdownTimer);
            this.raceStatus = 'ended';
            this.latestLeaderboard = msg.leaderboard || this.latestLeaderboard;
            sound.stopBgm();
            sound.playVictory();
            this._renderPodium(this.latestLeaderboard);
        } else if (msg.type === 'BACK_TO_LOBBY') {
            this.raceStatus = 'lobby';
            this.latestLeaderboard = msg.players || [];
            this._showMpSubView('mp-lobby');
            this._renderLobbyPlayers(this.latestLeaderboard);
            sound.startBgm('lobby');
        }
    }

    _beginPlayerRace(questions, raceStartAt, raceEndAt) {
        this.raceStatus = 'active';
        this.raceQuestions = questions || [];
        this.raceStartAt = raceStartAt;
        this.raceEndAt = raceEndAt;
        this.currentQIndex = 0;
        this.localScore = 0;
        this.localStreak = 0;
        this.localAnswers = [];

        this._showMpSubView('mp-race');
        document.getElementById('mp-race-player-name').textContent = `Peserta: ${this.playerName}`;
        document.getElementById('mp-race-quiz-title').textContent = this.hostQuiz ? this.hostQuiz.title : 'Quiz Bareng';
        document.getElementById('mp-race-score').textContent = '0';
        document.getElementById('mp-race-streak').textContent = '0x';

        this._renderPlayerQuestion();
        this._renderPlayerRaceLeaderboard();
        this._startRaceClock('mp-race-timer', () => {
            // Wait slightly for Host RACE_ENDED, or show podium locally
            if (this.raceStatus === 'active') {
                this.raceStatus = 'ended';
                sound.stopBgm();
                this._renderPodium(this.latestLeaderboard);
            }
        });
        sound.startBgm('race');
    }

    _renderPlayerQuestion() {
        const total = this.raceQuestions.length;
        if (this.currentQIndex >= total) {
            this._showPlayerFinishedWaiting();
            return;
        }

        const q = this.raceQuestions[this.currentQIndex];
        this.questionShownAt = Date.now();

        document.getElementById('mp-question-progress').textContent = `Soal ${this.currentQIndex + 1} dari ${total}`;
        document.getElementById('mp-progress-bar').style.width = `${Math.round((this.currentQIndex / total) * 100)}%`;
        document.getElementById('mp-question-text').textContent = q.q;

        const feedback = document.getElementById('mp-feedback-banner');
        if (feedback) feedback.classList.add('hidden');

        const grid = document.getElementById('mp-options-grid');
        grid.innerHTML = '';

        const badges = ['bg-sky-500/15 text-sky-600 dark:text-sky-400', 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', 'bg-amber-500/15 text-amber-600 dark:text-amber-400', 'bg-violet-500/15 text-violet-600 dark:text-violet-400'];

        q.options.forEach((opt, idx) => {
            const btn = document.createElement('button');
            btn.className = 'p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:border-emerald-500/50 text-left transition font-mono text-sm text-zinc-800 dark:text-zinc-200 flex items-center justify-between gap-3 shadow-sm';
            btn.innerHTML = `
                <span class="leading-snug">${escapeHtml(opt)}</span>
                <span class="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-xs font-bold ${badges[idx % 4]}">${String.fromCharCode(65 + idx)}</span>
            `;
            btn.onclick = () => this._handlePlayerAnswer(idx, btn);
            grid.appendChild(btn);
        });
    }

    _handlePlayerAnswer(selectedIdx, btnElement) {
        const q = this.raceQuestions[this.currentQIndex];
        const allButtons = document.querySelectorAll('#mp-options-grid button');
        allButtons.forEach(b => b.disabled = true);

        const questionTimeMs = Date.now() - this.questionShownAt;
        const isCorrect = selectedIdx === q.answer;

        this.localAnswers.push({
            qText: q.q,
            options: q.options,
            selected: selectedIdx,
            correct: q.answer
        });

        let earned = 0;
        if (isCorrect) {
            this.localStreak++;
            const clampedMs = Math.min(20000, Math.max(0, questionTimeMs));
            const speedBonus = Math.round(80 * (1 - clampedMs / 20000));
            const streakBonus = this.localStreak >= 2 ? 20 * Math.min(this.localStreak - 1, 5) : 0;
            earned = 100 + speedBonus + streakBonus;
            this.localScore += earned;
            sound.playCorrect(this.localStreak);
            btnElement.classList.add('border-emerald-500', 'bg-emerald-500/15');
        } else {
            this.localStreak = 0;
            sound.playWrong();
            btnElement.classList.add('border-rose-500', 'bg-rose-500/15');
            if (allButtons[q.answer]) {
                allButtons[q.answer].classList.add('border-emerald-500', 'bg-emerald-500/10');
            }
        }

        document.getElementById('mp-race-score').textContent = this.localScore;
        document.getElementById('mp-race-streak').textContent = `${this.localStreak}x`;

        const feedback = document.getElementById('mp-feedback-banner');
        if (feedback) {
            feedback.classList.remove('hidden');
            if (isCorrect) {
                feedback.className = 'rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-center bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 animate-pixel-pop';
                feedback.textContent = `BENAR! +${earned} POIN ${this.localStreak >= 2 ? `• STREAK ${this.localStreak}x!` : ''}`;
            } else {
                feedback.className = 'rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-center bg-rose-500/15 text-rose-600 dark:text-rose-400 animate-pixel-pop';
                feedback.textContent = `KURANG TEPAT • Jawaban: ${q.options[q.answer]}`;
            }
        }

        this._playerSendToHost({
            type: 'SUBMIT_ANSWER',
            playerId: this.playerId,
            qIndex: this.currentQIndex,
            selectedIdx,
            questionTimeMs
        });

        setTimeout(() => {
            if (this.raceStatus !== 'active') return;
            this.currentQIndex++;
            this._renderPlayerQuestion();
        }, 900);
    }

    _showPlayerFinishedWaiting() {
        document.getElementById('mp-progress-bar').style.width = '100%';
        document.getElementById('mp-question-progress').textContent = 'Semua Soal Selesai!';
        document.getElementById('mp-question-text').textContent = 'Hebat! Anda sudah menyelesaikan semua soal. Menunggu peserta lain atau waktu berakhir...';
        const feedback = document.getElementById('mp-feedback-banner');
        if (feedback) feedback.classList.add('hidden');
        document.getElementById('mp-options-grid').innerHTML = `
            <div class="sm:col-span-2 p-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-center space-y-2">
                <span class="text-xs font-pixel text-emerald-600 dark:text-emerald-400 block">FINISH!</span>
                <p class="text-xs font-mono text-zinc-600 dark:text-zinc-300">Pantau peringkat Anda di panel sebelah kanan hingga sesi berakhir.</p>
            </div>
        `;
    }

    // =========================================================
    // SHARED UI RENDERERS & CLOCKS
    // =========================================================
    _showMpSubView(subViewId) {
        app.showScreen('screen-multiplayer');
        document.getElementById('screen-multiplayer').className = 'block space-y-6';

        ['mp-lobby', 'mp-countdown', 'mp-race', 'mp-host-live', 'mp-podium'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            if (id === subViewId) el.classList.remove('hidden');
            else el.classList.add('hidden');
        });
    }

    _renderLobby() {
        document.getElementById('mp-room-code').textContent = this.activeRoom;
        document.getElementById('mp-role-badge').textContent = this.role === 'host' ? 'PEMBUAT SOAL (HOST)' : 'PESERTA';
        document.getElementById('mp-lobby-title').textContent = this.hostQuiz ? this.hostQuiz.title : '';
        document.getElementById('mp-lobby-meta').textContent = `${this.hostQuiz.questions.length} Soal • Durasi ${this._formatClock(this.durationSec)} • Host: ${this.playerName}`;

        if (this.role === 'host') {
            document.getElementById('mp-host-controls').classList.remove('hidden');
            document.getElementById('mp-player-wait').classList.add('hidden');
        } else {
            document.getElementById('mp-host-controls').classList.add('hidden');
            document.getElementById('mp-player-wait').classList.remove('hidden');
        }

        this._renderLobbyPlayers(this._getSortedLeaderboard());
    }

    _renderLobbyPlayers(playersArr) {
        const container = document.getElementById('mp-lobby-players');
        const countEl = document.getElementById('mp-player-count');
        if (countEl) countEl.textContent = playersArr.length;
        if (!container) return;

        if (playersArr.length === 0) {
            container.innerHTML = `
                <div class="col-span-full flex flex-col items-center justify-center py-8 text-center border border-dashed border-zinc-300 dark:border-zinc-800 rounded-xl">
                    <p class="text-xs font-mono text-zinc-500">Menunggu peserta bergabung menggunakan Kode Room <strong>${escapeHtml(this.activeRoom)}</strong>...</p>
                </div>
            `;
            return;
        }

        container.innerHTML = playersArr.map(p => {
            const initial = escapeHtml((p.name || 'P').charAt(0).toUpperCase());
            const isMe = p.id === this.playerId;
            const roleTag = p.isGuest ? '<span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">Tamu</span>' : '<span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400">Google</span>';
            return `
                <div class="p-3 rounded-xl border ${isMe ? 'border-emerald-500 bg-emerald-500/10' : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950'} flex items-center space-x-2.5 animate-pixel-pop">
                    <div class="w-8 h-8 rounded-lg ${escapeHtml(p.avatarColor || 'bg-emerald-500')} text-white font-pixel text-xs flex items-center justify-center shrink-0">${initial}</div>
                    <div class="min-w-0 flex-1">
                        <div class="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">${escapeHtml(p.name)}${isMe ? ' (Anda)' : ''}</div>
                        <div class="flex items-center space-x-1.5 mt-0.5">
                            <span class="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">SIAP</span>
                            ${roleTag}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    _runCountdown(onComplete) {
        clearInterval(this.countdownTimer);
        this._showMpSubView('mp-countdown');
        const numEl = document.getElementById('mp-countdown-number');
        const titleEl = document.getElementById('mp-countdown-quiz');
        if (titleEl && this.hostQuiz) titleEl.textContent = this.hostQuiz.title;

        let step = 3;
        const tick = () => {
            if (step > 0) {
                if (numEl) {
                    numEl.textContent = String(step);
                    numEl.className = 'text-7xl font-pixel text-emerald-500 animate-pixel-pop';
                }
                sound.playCountdown(step);
                step--;
            } else if (step === 0) {
                if (numEl) {
                    numEl.textContent = 'MULAI!';
                    numEl.className = 'text-5xl font-pixel text-amber-500 animate-pixel-pop';
                }
                sound.playCountdown(0);
                step--;
            } else {
                clearInterval(this.countdownTimer);
                onComplete();
            }
        };

        tick();
        this.countdownTimer = setInterval(tick, 820);
    }

    _startRaceClock(elementId, onExpire) {
        clearInterval(this.raceTimer);
        this.lastTickSecond = -1;

        const update = () => {
            const remainingSec = Math.max(0, Math.ceil((this.raceEndAt - Date.now()) / 1000));
            const el = document.getElementById(elementId);
            if (el) {
                el.textContent = this._formatClock(remainingSec);
                if (remainingSec <= 10) el.classList.add('text-rose-500');
                else el.classList.remove('text-rose-500');
            }
            if (remainingSec <= 10 && remainingSec > 0 && remainingSec !== this.lastTickSecond) {
                this.lastTickSecond = remainingSec;
                sound.playTick(true);
            }
            if (remainingSec <= 0) {
                clearInterval(this.raceTimer);
                onExpire();
            }
        };

        update();
        this.raceTimer = setInterval(update, 250);
    }

    _renderPlayerRaceLeaderboard() {
        const container = document.getElementById('mp-race-leaderboard');
        const rankBadge = document.getElementById('mp-race-rank');
        if (!container) return;

        const list = this.latestLeaderboard || [];
        const myIdx = list.findIndex(p => p.id === this.playerId);
        if (rankBadge) {
            rankBadge.textContent = myIdx >= 0 ? `#${myIdx + 1}/${list.length}` : '#-';
        }

        container.innerHTML = list.map((p, idx) => {
            const isMe = p.id === this.playerId;
            return `
                <div class="p-2.5 rounded-xl border ${isMe ? 'border-emerald-500 bg-emerald-500/10' : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950'} flex items-center justify-between gap-2 text-xs">
                    <div class="flex items-center space-x-2 min-w-0">
                        <span class="w-5 text-center font-mono font-bold ${idx === 0 ? 'text-amber-500' : 'text-zinc-500'}">#${idx + 1}</span>
                        <span class="truncate font-semibold text-zinc-900 dark:text-zinc-100">${escapeHtml(p.name)}${isMe ? ' (Anda)' : ''}</span>
                    </div>
                    <div class="flex items-center space-x-2 shrink-0 font-mono">
                        ${p.finished ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">DONE</span>' : ''}
                        <span class="font-bold text-zinc-900 dark:text-zinc-100">${p.score}</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    _renderHostLiveBoard() {
        document.getElementById('mp-host-live-code').textContent = this.activeRoom;
        document.getElementById('mp-host-live-title').textContent = this.hostQuiz.title;

        const list = this._getSortedLeaderboard();
        const totalQ = this.hostQuiz.questions.length;
        const finishedCount = list.filter(p => p.finished).length;
        document.getElementById('mp-host-finished-count').textContent = `${finishedCount} / ${list.length} Selesai`;

        const container = document.getElementById('mp-host-leaderboard');
        container.innerHTML = list.map((p, idx) => {
            const pct = Math.round((p.answeredCount / totalQ) * 100);
            const acc = p.answeredCount > 0 ? Math.round((p.correctCount / p.answeredCount) * 100) : 0;
            return `
                <div class="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center space-x-3">
                            <span class="w-7 h-7 rounded-lg font-mono font-bold text-xs flex items-center justify-center ${idx === 0 ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'}">#${idx + 1}</span>
                            <div>
                                <div class="flex items-center space-x-2">
                                    <span class="text-sm font-bold text-zinc-900 dark:text-zinc-100">${escapeHtml(p.name)}</span>
                                    ${p.isGuest ? '<span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">Tamu</span>' : '<span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400">Google</span>'}
                                </div>
                                <div class="text-[11px] font-mono text-zinc-500">Soal ${p.answeredCount}/${totalQ} • Akurasi ${acc}% • Streak ${p.streak}x</div>
                            </div>
                        </div>
                        <div class="text-right font-mono">
                            <div class="text-lg font-bold text-emerald-600 dark:text-emerald-400">${p.score} pts</div>
                            <div class="text-[10px] text-zinc-500">${p.finished ? 'SELESAI' : 'MENGERJAKAN'}</div>
                        </div>
                    </div>
                    <div class="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                        <div class="h-full bg-emerald-500 transition-all duration-300" style="width: ${pct}%"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    _renderPodium(leaderboard) {
        this._showMpSubView('mp-podium');
        document.getElementById('mp-podium-subtitle').textContent = `${this.hostQuiz ? this.hostQuiz.title : 'Quiz Bareng'} • Room ${this.activeRoom}`;

        const playAgainBtn = document.getElementById('mp-play-again-btn');
        if (playAgainBtn) {
            if (this.role === 'host') playAgainBtn.classList.remove('hidden');
            else playAgainBtn.classList.add('hidden');
        }

        const top3El = document.getElementById('mp-top3-podium');
        const listEl = document.getElementById('mp-final-ranking-list');
        const list = leaderboard || [];

        // Display podium order: 2nd, 1st, 3rd on desktop; 1st, 2nd, 3rd on mobile
        const podiumSlots = [
            { rank: 2, p: list[1], height: 'order-2 sm:order-1 sm:pt-6', border: 'border-zinc-400 dark:border-zinc-600', badge: 'JUARA 2', color: 'text-zinc-500 dark:text-zinc-300' },
            { rank: 1, p: list[0], height: 'order-1 sm:order-2 sm:pb-4', border: 'border-amber-500 bg-amber-500/10', badge: 'JUARA 1', color: 'text-amber-500' },
            { rank: 3, p: list[2], height: 'order-3 sm:order-3 sm:pt-10', border: 'border-orange-500/60', badge: 'JUARA 3', color: 'text-orange-500' }
        ];

        top3El.innerHTML = podiumSlots.map(slot => {
            if (!slot.p) {
                return `<div class="hidden sm:block"></div>`;
            }
            return `
                <div class="${slot.height}">
                    <div class="p-5 rounded-2xl border-2 ${slot.border} bg-zinc-50 dark:bg-zinc-950 space-y-2 animate-pixel-pop">
                        <span class="text-[10px] font-pixel ${slot.color} block">${slot.badge}</span>
                        <div class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">${escapeHtml(slot.p.name)}</div>
                        <div class="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400">${slot.p.score}</div>
                        <div class="text-[11px] font-mono text-zinc-500">${slot.p.correctCount} Benar</div>
                    </div>
                </div>
            `;
        }).join('');

        listEl.innerHTML = list.map((p, idx) => {
            const isMe = p.id === this.playerId;
            const totalQ = this.hostQuiz ? (this.hostQuiz.questions ? this.hostQuiz.questions.length : this.hostQuiz.questionCount) : p.answeredCount;
            const timeTxt = p.finishTimeMs != null ? `${(p.finishTimeMs / 1000).toFixed(1)}s` : 'Waktu Habis';
            return `
                <div class="p-3.5 rounded-xl border ${isMe ? 'border-emerald-500 bg-emerald-500/10' : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950'} flex items-center justify-between text-xs font-mono">
                    <div class="flex items-center space-x-3">
                        <span class="w-6 font-bold ${idx === 0 ? 'text-amber-500' : 'text-zinc-500'}">#${idx + 1}</span>
                        <span class="font-sans font-bold text-sm text-zinc-900 dark:text-zinc-100">${escapeHtml(p.name)}${isMe ? ' (Anda)' : ''}</span>
                    </div>
                    <div class="flex items-center space-x-4">
                        <span class="text-zinc-500 hidden sm:inline">${p.correctCount}/${totalQ || p.answeredCount} Benar</span>
                        <span class="text-zinc-500 hidden md:inline">${timeTxt}</span>
                        <span class="font-bold text-emerald-600 dark:text-emerald-400 text-sm">${p.score} pts</span>
                    </div>
                </div>
            `;
        }).join('');

        // Personal Answer Review for Players
        const reviewBox = document.getElementById('mp-personal-review');
        const reviewList = document.getElementById('mp-review-list');
        if (this.role === 'player' && this.localAnswers.length > 0 && reviewBox && reviewList) {
            reviewBox.classList.remove('hidden');
            reviewList.innerHTML = '';
            this.localAnswers.forEach((ans, idx) => {
                const ok = ans.selected === ans.correct;
                const div = document.createElement('div');
                div.className = `p-4 rounded-lg border text-xs space-y-1.5 ${ok ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-900/50' : 'bg-rose-50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-900/50'}`;
                div.innerHTML = `
                    <div class="flex items-center justify-between font-mono">
                        <span class="font-bold text-zinc-800 dark:text-zinc-200">Soal #${idx + 1}: ${escapeHtml(ans.qText)}</span>
                        <span class="${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${ok ? 'BENAR' : 'SALAH'}</span>
                    </div>
                    <p class="text-zinc-600 dark:text-zinc-400">Jawaban Anda: <span class="font-semibold text-zinc-900 dark:text-zinc-100">${escapeHtml(ans.options[ans.selected] || '-')}</span></p>
                    ${!ok ? `<p class="text-emerald-600 dark:text-emerald-400">Jawaban Benar: <span class="font-semibold">${escapeHtml(ans.options[ans.correct])}</span></p>` : ''}
                `;
                reviewList.appendChild(div);
            });
        } else if (reviewBox) {
            reviewBox.classList.add('hidden');
        }
    }

    copyInvite() {
        if (!this.activeRoom) return;
        const url = `${window.location.origin}${window.location.pathname}?room=${this.activeRoom}`;
        const text = `Yuk ikutan Quiz Bareng! Kode Room: ${this.activeRoom}\nLink: ${url}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).catch(() => {});
        } else {
            prompt('Salin link undangan berikut:', text);
        }
        const fb = document.getElementById('mp-copy-feedback');
        if (fb) {
            fb.classList.remove('hidden');
            setTimeout(() => fb.classList.add('hidden'), 2000);
        }
    }

    leaveRoom() {
        if (this.role === 'player' && this.activeRoom) {
            this._playerSendToHost({ type: 'LEAVE', playerId: this.playerId });
        }
        this.cleanupNetwork();
        app.showHome();
    }

    cleanupNetwork() {
        clearInterval(this.raceTimer);
        clearInterval(this.countdownTimer);
        clearTimeout(this.joinTimeout);
        sound.stopBgm();

        if (this.bc) {
            try { this.bc.close(); } catch (e) {}
            this.bc = null;
        }
        if (this.playerConn) {
            try { this.playerConn.close(); } catch (e) {}
            this.playerConn = null;
        }
        this.hostConnections.forEach(c => {
            try { c.close(); } catch (e) {}
        });
        this.hostConnections.clear();

        if (this.peer) {
            try { this.peer.destroy(); } catch (e) {}
            this.peer = null;
        }
        this.activeRoom = null;
        this.role = null;
    }

    _formatClock(totalSec) {
        const s = Math.max(0, Math.floor(totalSec));
        const m = String(Math.floor(s / 60)).padStart(2, '0');
        const rem = String(s % 60).padStart(2, '0');
        return `${m}:${rem}`;
    }
}

// =========================================================
// SUPABASE GOOGLE AUTH MANAGER
// =========================================================
class AuthManager {
    constructor() {
        this.client = null;
        this.user = null;
        this.url = '';
        this.anonKey = '';
        this._lastSyncedUserId = undefined;
    }

    async init() {
        let url = '';
        let anonKey = '';

        try {
            const res = await fetch('/api/supabase-config');
            if (res.ok) {
                const cfg = await res.json();
                url = cfg.url || '';
                anonKey = cfg.anonKey || '';
            }
        } catch (e) {}

        if (!url || !anonKey) {
            url = localStorage.getItem('quiz_pulse_sb_url') || 'https://mzrkvjorsuhlbkbtdheh.supabase.co';
            anonKey = localStorage.getItem('quiz_pulse_sb_key') || 'sb_publishable_4xxAasg-_Yv3-GZ0-KOkAA_Ta5YKkDy';
        }

        if (url && anonKey) {
            await this._initClient(url, anonKey);
        } else {
            this.updateUI();
        }
    }

    async _syncAppRepo(force = false) {
        const nextId = this.user ? this.user.id : null;
        if (!force && this._lastSyncedUserId === nextId) return;
        this._lastSyncedUserId = nextId;
        if (typeof app !== 'undefined' && typeof app.syncUserQuizzes === 'function') {
            await app.syncUserQuizzes(this.user);
        }
    }

    async _initClient(url, anonKey) {
        this.url = url.trim();
        this.anonKey = anonKey.trim();
        if (typeof window === 'undefined' || !window.supabase || typeof window.supabase.createClient !== 'function') {
            this.updateUI();
            return false;
        }

        try {
            this.client = window.supabase.createClient(this.url, this.anonKey);
            const { data } = await this.client.auth.getSession();
            this.user = data && data.session ? data.session.user : null;
            this.client.auth.onAuthStateChange(async (event, session) => {
                this.user = session ? session.user : null;
                this.updateUI();
                this._autofillNames();
                await this._syncAppRepo();
            });
            this.updateUI();
            this._autofillNames();
            await this._syncAppRepo(true);
            return true;
        } catch (err) {
            console.error('Supabase Auth Init Error:', err);
            this.client = null;
            this.updateUI();
            return false;
        }
    }

    isLoggedIn() {
        return Boolean(this.user);
    }

    requireLogin(featureName = 'fitur ini') {
        if (this.isLoggedIn()) return true;
        const msgEl = document.getElementById('login-required-message');
        if (msgEl) {
            msgEl.textContent = `Untuk menggunakan fitur ${featureName}, silakan login dengan akun Google terlebih dahulu. Setelah login, Anda bisa membuat kuis, menggunakan AI Generator, ekspor/impor JSON, dan menjadi host Quiz Bareng (Live).`;
        }
        const modal = document.getElementById('login-required-modal');
        if (modal) {
            modal.classList.remove('hidden');
            refreshIcons();
        } else {
            alert(`Silakan login dengan akun Google terlebih dahulu untuk menggunakan fitur ${featureName}.`);
        }
        return false;
    }

    closeLoginRequiredModal() {
        const modal = document.getElementById('login-required-modal');
        if (modal) modal.classList.add('hidden');
    }

    async loginFromRequiredModal() {
        this.closeLoginRequiredModal();
        await this.loginWithGoogle();
    }

    getDisplayName() {
        if (!this.user) return '';
        const meta = this.user.user_metadata || {};
        return meta.full_name || meta.name || (this.user.email ? this.user.email.split('@')[0] : '');
    }

    _autofillNames() {
        const displayName = this.getDisplayName();
        if (!displayName) return;

        const hostInput = document.getElementById('host-name-input');
        const homeJoin = document.getElementById('home-join-name');
        const modalJoin = document.getElementById('modal-join-name');

        if (hostInput && (!hostInput.value || hostInput.value === 'Host')) hostInput.value = displayName.slice(0, 18);
        if (homeJoin && !homeJoin.value) homeJoin.value = displayName.slice(0, 18);
        if (modalJoin && !modalJoin.value) modalJoin.value = displayName.slice(0, 18);
    }

    updateUI() {
        const loginBtn = document.getElementById('auth-login-btn');
        const userBox = document.getElementById('auth-user-box');
        const nameEl = document.getElementById('auth-user-name');
        const avatarEl = document.getElementById('auth-avatar');

        if (this.user) {
            if (loginBtn) loginBtn.classList.add('hidden');
            if (userBox) {
                userBox.classList.remove('hidden');
                userBox.classList.add('flex');
            }
            if (nameEl) nameEl.textContent = this.getDisplayName() || 'Google User';
            const avatarUrl = (this.user.user_metadata && (this.user.user_metadata.avatar_url || this.user.user_metadata.picture)) || '';
            if (avatarEl) {
                if (avatarUrl) {
                    avatarEl.src = avatarUrl;
                    avatarEl.classList.remove('hidden');
                } else {
                    avatarEl.classList.add('hidden');
                }
            }
        } else {
            if (loginBtn) loginBtn.classList.remove('hidden');
            if (userBox) {
                userBox.classList.add('hidden');
                userBox.classList.remove('flex');
            }
        }
        refreshIcons();
    }

    openConfigModal() {
        const modal = document.getElementById('supabase-config-modal');
        const urlInput = document.getElementById('sb-url-input');
        const keyInput = document.getElementById('sb-key-input');
        if (urlInput) urlInput.value = this.url || localStorage.getItem('quiz_pulse_sb_url') || '';
        if (keyInput) keyInput.value = this.anonKey || localStorage.getItem('quiz_pulse_sb_key') || '';
        if (modal) modal.classList.remove('hidden');
    }

    closeConfigModal() {
        const modal = document.getElementById('supabase-config-modal');
        if (modal) modal.classList.add('hidden');
    }

    async saveConfig(e) {
        e.preventDefault();
        const url = document.getElementById('sb-url-input').value.trim();
        const key = document.getElementById('sb-key-input').value.trim();
        if (!url || !key) return;

        localStorage.setItem('quiz_pulse_sb_url', url);
        localStorage.setItem('quiz_pulse_sb_key', key);
        this.closeConfigModal();

        const ok = await this._initClient(url, key);
        if (ok) {
            await this.loginWithGoogle();
        } else {
            alert('Gagal menginisialisasi Supabase. Periksa URL dan Anon Key Anda.');
        }
    }

    async loginWithGoogle() {
        if (!this.client) {
            this.openConfigModal();
            return;
        }

        const redirectTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
        const { error } = await this.client.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo,
                queryParams: {
                    prompt: 'select_account'
                }
            }
        });

        if (error) {
            alert('Gagal Login Google via Supabase: ' + error.message);
        }
    }

    async switchAccount() {
        await this.loginWithGoogle();
    }

    async logout() {
        if (this.client) {
            await this.client.auth.signOut();
        }
        this.user = null;
        this.updateUI();
        await this._syncAppRepo(true);
        if (typeof app !== 'undefined') {
            app.showHome();
        }
    }
}

// =========================================================
// SAFE BOOTSTRAP
// =========================================================
const auth = new AuthManager();
const app = new QuizApp();
const multiplayer = new MultiplayerEngine();

document.addEventListener('DOMContentLoaded', () => {
    theme.init();
    sound.attachInteractiveListeners();
    app.init();
    auth.init();

    // Auto-open join modal if URL contains ?room=CODE
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
        const cleanCode = roomParam.trim().toUpperCase().slice(0, 6);
        const homePin = document.getElementById('home-join-pin');
        if (homePin) homePin.value = cleanCode;
        multiplayer.openJoinModal(cleanCode);
    }
});
