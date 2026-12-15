// js/components/AudioBoard.js v4 — 4-channel category mixer

export class AudioBoard {
    constructor(containerId) {
        this.container = document.getElementById(containerId);
        this.allBlocks = [];
        this.audioBlocks = [];
        this.textBlocks = [];
        this.players = {}; // { url: Audio }
        // Per-category volumes
        this.channelVolumes = { sintonia: 1.0, efectos: 1.0, musica: 1.0, voz: 1.0 };
        this._masterVol = 1.0;
        this.audioContext = null;
        this.streamDestination = null;
        this._connectedElements = new WeakSet();
        this.initKeyboardListeners();
    }

    updateBoard(blocks) {
        this.allBlocks = blocks;
        this.audioBlocks = blocks.filter(b => b.type === 'audio');
        this.textBlocks = blocks.filter(b => b.type === 'text');
        this.render();
    }

    render() {
        this.container.innerHTML = '';

        if (this.audioBlocks.length === 0) {
            this.container.innerHTML = `
                <div style="color:#94a3b8; font-size:13px; padding:15px; text-align:center; width:100%;">
                    <i class="fa-solid fa-music" style="margin-right:6px; opacity:0.6;"></i>No hay pistas de audio (sintonías o música) en la escaleta.
                </div>
            `;
            return;
        }

        const wrapperDiv = document.createElement('div');
        wrapperDiv.style.cssText = 'display:flex;gap:15px;flex-wrap:wrap;justify-content:center;width:100%;';
        wrapperDiv.className = 'audio-buttons-container';

        // === BOTONES EXCLUSIVAMENTE PARA AUDIOS (Sintonías y Música) ===
        this.audioBlocks.forEach((block, index) => {
            const btnWrapper = document.createElement('div');
            btnWrapper.className = 'audio-btn-wrapper';

            const btn = document.createElement('button');
            // Color by category matching the mixer channels
            const catColors = { sintonia: '#f06292', efectos: '#ff9800', musica: '#4caf50' };
            const btnColor = catColors[block.category] || '#00acc1';
            btn.className = 'audio-btn';
            btn.style.background = btnColor;
            const featureTags = [
                block.loop ? 'Bucle 🔁' : '',
                block.fadeIn ? 'Fade In 📈' : '',
                block.fadeOut ? 'Fade Out 📉' : ''
            ].filter(Boolean);
            btn.title = block.title + (featureTags.length ? ` (${featureTags.join(', ')})` : '');
            btn.id = 'btn-audio-' + block.id;

            let iconClass = 'fa-music';
            if (block.category === 'efectos') iconClass = 'fa-bolt';
            else if (block.category === 'musica') iconClass = 'fa-headphones';
            const t = (block.title || '').toLowerCase();
            if (t.includes('noticias')) iconClass = 'fa-newspaper';
            else if (t.includes('tranquila') || t.includes('fondo')) iconClass = 'fa-spa';
            else if (t.includes('aplausos')) iconClass = 'fa-hands-clapping';
            else if (t.includes('risa')) iconClass = 'fa-face-laugh-squint';
            else if (t.includes('campanilla') || t.includes('ding')) iconClass = 'fa-bell';
            else if (t.includes('redoble') || t.includes('tambor')) iconClass = 'fa-drum';

            btn.innerHTML = '<i class="fa-solid ' + iconClass + '"></i>';
            btn.dataset.iconClass = iconClass;

            const key = index + 1;
            block.keyboardKey = key.toString();
            if (key <= 9) {
                const badge = document.createElement('div');
                badge.className = 'shortcut-badge';
                badge.innerText = key;
                btn.appendChild(badge);
            }

            const titleLabel = document.createElement('div');
            titleLabel.className = 'btn-title';
            titleLabel.innerText = block.title;

            btn.addEventListener('click', () => {
                btn.blur();
                this.toggleAudio(block, btn);
            });
            btnWrapper.appendChild(btn);
            btnWrapper.appendChild(titleLabel);

            const flagsDiv = document.createElement('div');
            flagsDiv.id = 'badges-audio-' + block.id;
            flagsDiv.style.cssText = 'font-size:10px; color:#64748b; display:flex; gap:4px; justify-content:center; flex-wrap:wrap; margin-top:2px;';
            btnWrapper.appendChild(flagsDiv);
            this._renderFlagsInto(flagsDiv, block);

            // Conservar indicador visual si este audio ya estaba sonando tras un refresco en vivo
            const normalizedUrl = (block.audioUrl || '').replace('res.cloudinary.com', 'res-1.cloudinary.com');
            const activePlayer = this.players[block.audioUrl] || this.players[normalizedUrl];
            if (activePlayer && !activePlayer.paused) {
                this.setPlayingUI(btn, activePlayer, block.id);
            }

            wrapperDiv.appendChild(btnWrapper);
        });

        this.container.appendChild(wrapperDiv);
    }

    _renderFlagsInto(flagsDiv, block) {
        if (!flagsDiv) return;
        flagsDiv.innerHTML = '';
        if (block.loop) flagsDiv.innerHTML += '<span title="Reproducción en bucle" style="background:#e0f2fe;color:#0284c7;padding:1px 5px;border-radius:6px;font-weight:700;">🔁</span>';
        if (block.fadeIn) flagsDiv.innerHTML += '<span title="Fade In activo" style="background:#e0f2fe;color:#0284c7;padding:1px 5px;border-radius:6px;font-weight:700;">📈In</span>';
        if (block.fadeOut) flagsDiv.innerHTML += '<span title="Fade Out activo" style="background:#e0f2fe;color:#0284c7;padding:1px 5px;border-radius:6px;font-weight:700;">📉Out</span>';
    }

    updateBlockBadges(block) {
        if (!block) return;
        const btn = document.getElementById('btn-audio-' + block.id);
        if (btn) {
            const featureTags = [
                block.loop ? 'Bucle 🔁' : '',
                block.fadeIn ? 'Fade In 📈' : '',
                block.fadeOut ? 'Fade Out 📉' : ''
            ].filter(Boolean);
            btn.title = block.title + (featureTags.length ? ` (${featureTags.join(', ')})` : '');
        }
        const flagsDiv = document.getElementById('badges-audio-' + block.id);
        this._renderFlagsInto(flagsDiv, block);
    }

    renderMixer() {
        const existingMixer = document.getElementById('live-mixer');
        if (existingMixer) existingMixer.remove();
        if (!document.body.classList.contains('live-mode')) return;

        const mixer = document.createElement('div');
        mixer.id = 'live-mixer';
        mixer.style.cssText = 'background:#1a1a2e;border-radius:12px;padding:12px 20px;box-sizing:border-box;width:100%;';

        const title = document.createElement('div');
        title.style.cssText = 'color:#eee;font-size:12px;font-weight:bold;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px;';
        title.innerHTML = '<i class="fa-solid fa-sliders" style="color:#f06292;margin-right:6px;"></i>Mesa de mezclas';
        mixer.appendChild(title);

        const channels = document.createElement('div');
        channels.style.cssText = 'display:flex;gap:12px;align-items:flex-end;overflow-x:auto;';

        const channelDefs = [
            { key: 'sintonia', label: '🎙️ Sint.', color: '#f06292' },
            { key: 'musica',   label: '🎵 Mus.',  color: '#4caf50' },
        ];

        channelDefs.forEach(def => {
            const ch = this._makeChannel(def.label, def.color,
                () => this.channelVolumes[def.key],
                (v) => {
                    this.channelVolumes[def.key] = v;
                    // Update all playing players in this category
                    this.audioBlocks.filter(b => b.category === def.key && b.audioUrl).forEach(b => {
                        const p = this.players[b.audioUrl];
                        if (p && !p.paused) {
                            const factor = p._fadeFactor !== undefined ? p._fadeFactor : 1.0;
                            p.volume = Math.max(0, Math.min(1.0, v * this._masterVol * factor));
                        }
                    });
                }
            );
            channels.appendChild(ch);
        });

        // Master fader (azul)
        const masterCh = this._makeChannel('MASTER', '#00acc1',
            () => this._masterVol,
            (v) => {
                this._masterVol = v;
                Object.entries(this.players).forEach(([url, p]) => {
                    const block = this.audioBlocks.find(b => b.audioUrl === url);
                    if (block && p && !p.paused) {
                        const factor = p._fadeFactor !== undefined ? p._fadeFactor : 1.0;
                        p.volume = Math.max(0, Math.min(1.0, (this.channelVolumes[block.category] || 1.0) * v * factor));
                    }
                });
            },
            true
        );
        channels.appendChild(masterCh);

        mixer.appendChild(channels);

        // Place mixer: in left col if exists, else after botonera
        const leftCol = document.getElementById('live-left-col');
        if (leftCol) {
            leftCol.appendChild(mixer);
        } else {
            const botonera = document.getElementById('audioBoard');
            if (botonera && botonera.parentNode) {
                botonera.parentNode.insertBefore(mixer, botonera.nextSibling);
            }
        }
    }

    _makeChannel(label, color, getVol, setVol, isMaster = false) {
        const ch = document.createElement('div');
        ch.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:5px;min-width:52px;border-radius:8px;padding:8px 6px;box-sizing:border-box;background:' + (isMaster ? '#0f3460' : '#16213e') + ';' + (isMaster ? 'border:1px solid ' + color + ';' : '');

        const volLabel = document.createElement('div');
        volLabel.style.cssText = 'color:' + color + ';font-size:11px;font-weight:bold;font-family:monospace;';
        volLabel.innerText = Math.round(getVol() * 100) + '%';

        const fader = document.createElement('input');
        fader.type = 'range';
        fader.min = '0';
        fader.max = '100';
        fader.value = Math.round(getVol() * 100);
        fader.style.cssText = 'writing-mode:vertical-lr;direction:rtl;width:28px;height:80px;accent-color:' + color + ';cursor:pointer;';

        fader.addEventListener('input', (e) => {
            const v = parseInt(e.target.value) / 100;
            setVol(v);
            volLabel.innerText = e.target.value + '%';
        });

        const name = document.createElement('div');
        name.innerText = label;
        name.style.cssText = 'color:' + (isMaster ? color : '#aaa') + ';font-size:10px;text-align:center;line-height:1.2;font-weight:' + (isMaster ? 'bold' : 'normal') + ';';

        ch.appendChild(volLabel);
        ch.appendChild(fader);
        ch.appendChild(name);
        return ch;
    }

    highlightLiveBlocks(currentSeconds) {
        import('../utils/timeUtils.js').then(module => {
            this.audioBlocks.forEach(block => {
                const btn = document.getElementById('btn-audio-' + block.id);
                if (btn) {
                    const startSec = module.timeToSeconds(block.startTime);
                    const endSec = module.timeToSeconds(block.endTime || block.duration || block.startTime);
                    if (currentSeconds >= startSec && currentSeconds < endSec) {
                        btn.classList.add('live-active');
                    } else {
                        btn.classList.remove('live-active');
                    }
                }
            });
        });
    }

    getAudioContext() {
        if (!this.audioContext) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                this.audioContext = new AudioCtx();
                this.streamDestination = this.audioContext.createMediaStreamDestination();
            }
        }
        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
        return this.audioContext;
    }

    getRecordingStream() {
        this.getAudioContext();
        if (this.audioContext && this.streamDestination) {
            Object.values(this.players).forEach(p => this._connectPlayerToContext(p));
            return this.streamDestination.stream;
        }
        return null;
    }

    _connectPlayerToContext(player) {
        if (!this.audioContext || !this.streamDestination) return;
        if (this._connectedElements.has(player)) return;
        try {
            const source = this.audioContext.createMediaElementSource(player);
            source.connect(this.audioContext.destination);
            source.connect(this.streamDestination);
            this._connectedElements.add(player);
        } catch (e) {
            console.warn("AudioBoard: No se pudo conectar el reproductor a Web Audio:", e);
        }
    }

    _clearFade(player) {
        if (player && player._fadeInterval) {
            clearInterval(player._fadeInterval);
            player._fadeInterval = null;
        }
        if (player) {
            player._isFadingOut = false;
        }
    }

    _applyPlayerVolume(player, block) {
        if (!player || !block) return;
        const catVol = this.channelVolumes[block.category] !== undefined ? this.channelVolumes[block.category] : 1.0;
        const factor = player._fadeFactor !== undefined ? player._fadeFactor : 1.0;
        player.volume = Math.max(0, Math.min(1.0, catVol * this._masterVol * factor));
    }

    _startFadeIn(player, block, durationMs = 4000) {
        this._clearFade(player);
        const dur = (Number.isFinite(player.duration) && player.duration > 0)
            ? Math.min(durationMs, Math.max(800, player.duration * 450))
            : durationMs;
        player._fadeFactor = 0.0;
        this._applyPlayerVolume(player, block);
        const startTime = Date.now();
        player._fadeInterval = setInterval(() => {
            if (player.paused) {
                this._clearFade(player);
                player._fadeFactor = 1.0;
                return;
            }
            const progress = Math.min(1.0, (Date.now() - startTime) / dur);
            // Curva cuadrática perceptual: el volumen entra suavemente desde silencio real
            player._fadeFactor = progress * progress;
            this._applyPlayerVolume(player, block);
            if (progress >= 1.0) {
                this._clearFade(player);
                player._fadeFactor = 1.0;
            }
        }, 30);
    }

    _startFadeOutAndStop(player, block, btnElement, durationMs = 4000) {
        this._clearFade(player);
        player._isFadingOut = true;
        if (btnElement) btnElement.style.opacity = '0.72';
        const dur = Math.max(400, durationMs);
        const startFactor = player._fadeFactor !== undefined ? player._fadeFactor : 1.0;
        const startTime = Date.now();
        player._fadeInterval = setInterval(() => {
            if (player.paused) {
                this._clearFade(player);
                player._fadeFactor = 1.0;
                this.resetPlayingUI(btnElement);
                return;
            }
            const progress = Math.min(1.0, (Date.now() - startTime) / dur);
            // Curva cuadrática descendente para atenuación progresiva bien perceptible
            player._fadeFactor = Math.max(0.0, startFactor * Math.pow(1.0 - progress, 2));
            this._applyPlayerVolume(player, block);
            if (progress >= 1.0) {
                this._clearFade(player);
                player.pause();
                player.currentTime = 0;
                player._fadeFactor = 1.0;
                this.resetPlayingUI(btnElement);
            }
        }, 30);
    }

    toggleAudio(block, btnElement) {
        let url = block.audioUrl;
        if (!url) return;
        if (url.includes('res.cloudinary.com')) {
            url = url.replace('res.cloudinary.com', 'res-1.cloudinary.com');
            block.audioUrl = url;
        }

        let player = this.players[url];

        if (player && !player.paused) {
            if (player._isFadingOut) {
                // Segundo clic durante el fade-out: corte inmediato
                this._clearFade(player);
                player.pause();
                player.currentTime = 0;
                player._fadeFactor = 1.0;
                this.resetPlayingUI(btnElement);
                return;
            }
            if (block.fadeOut) {
                this._startFadeOutAndStop(player, block, btnElement, 4000);
                return;
            }
            this._clearFade(player);
            player.pause();
            player.currentTime = 0;
            player._fadeFactor = 1.0;
            this.resetPlayingUI(btnElement);
            return;
        }

        if (!player) {
            player = new Audio();
            player.crossOrigin = 'anonymous';
            player.src = url;
            this.players[url] = player;
            if (this.audioContext && this.streamDestination) {
                this._connectPlayerToContext(player);
            }
        } else if (this.audioContext && this.streamDestination) {
            this._connectPlayerToContext(player);
        }

        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }

        this._clearFade(player);
        player.loop = !!block.loop;
        player._fadeFactor = block.fadeIn ? 0.0 : 1.0;
        this._applyPlayerVolume(player, block);
        player.currentTime = 0;

        player.ontimeupdate = () => {
            if (!block.loop && block.fadeOut && !player._isFadingOut && !player.paused && Number.isFinite(player.duration) && player.duration > 4.5) {
                const remaining = player.duration - player.currentTime;
                if (remaining > 0.05 && remaining <= 4.0) {
                    this._startFadeOutAndStop(player, block, btnElement, Math.max(500, remaining * 1000));
                }
            }
        };

        player.play().then(() => {
            this.setPlayingUI(btnElement, player, block.id);
            if (block.fadeIn) {
                this._startFadeIn(player, block, 4000);
            }
        }).catch(e => {
            console.error("Error reproduciendo audio:", e);
            this._clearFade(player);
            player._fadeFactor = 1.0;
            this.resetPlayingUI(btnElement);
            if (window.Swal) {
                Swal.fire({
                    icon: 'warning',
                    title: 'No se pudo reproducir',
                    text: 'El audio no pudo cargarse desde el servidor. Comprueba la conexión o permisos de red.',
                    toast: true,
                    position: 'top-end',
                    showConfirmButton: false,
                    timer: 3500
                });
            }
        });
    }

    resetPlayingUI(btnElement) {
        if (!btnElement) return;
        const targetBtn = (!btnElement.isConnected && btnElement.id)
            ? document.getElementById(btnElement.id)
            : btnElement;
        if (!targetBtn) return;
        targetBtn.style.boxShadow = '';
        targetBtn.style.transform = '';
        targetBtn.style.opacity = '';
        const i = targetBtn.querySelector('i');
        if (i && targetBtn.dataset.iconClass) i.className = 'fa-solid ' + targetBtn.dataset.iconClass;
    }

    setPlayingUI(btnElement, player, blockId = null) {
        if (btnElement) {
            btnElement.style.boxShadow = '0 0 15px #4caf50';
            btnElement.style.transform = 'scale(0.95)';
            btnElement.style.opacity = '';
            const i = btnElement.querySelector('i');
            if (i) i.className = 'fa-solid fa-stop';
        }

        const resolvedBlockId = blockId || (btnElement?.id?.startsWith('btn-audio-') ? btnElement.id.slice('btn-audio-'.length) : null);
        player.onended = () => {
            this._clearFade(player);
            player._fadeFactor = 1.0;
            const liveBtn = resolvedBlockId ? document.getElementById('btn-audio-' + resolvedBlockId) : btnElement;
            this.resetPlayingUI(liveBtn);
        };
    }

    _isTextEditingTarget(target) {
        if (document.querySelector('.swal2-container')) return true;
        if (!target) return false;
        if (target.isContentEditable) return true;
        if (target.tagName === 'TEXTAREA') return true;
        if (target.tagName === 'INPUT') {
            const type = (target.type || 'text').toLowerCase();
            return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(type);
        }
        return false;
    }

    initKeyboardListeners() {
        if (this._keyboardHandler) {
            window.removeEventListener('keydown', this._keyboardHandler, true);
        }
        this._keyboardHandler = (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (this._isTextEditingTarget(e.target)) return;

            let key = /^[1-9]$/.test(e.key) ? e.key : '';
            if (!key && !e.shiftKey && e.code) {
                const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
                if (m) key = m[1];
            }
            if (!key) return;

            const block = this.audioBlocks.find(b => b.keyboardKey === key);
            if (block) {
                e.preventDefault();
                const btn = document.getElementById('btn-audio-' + block.id);
                if (btn) {
                    btn.style.transform = 'scale(0.92)';
                    setTimeout(() => {
                        const p = this.players[block.audioUrl];
                        if (p && !p.paused) {
                            btn.style.transform = 'scale(0.95)';
                        } else {
                            btn.style.transform = '';
                        }
                    }, 120);
                }
                this.toggleAudio(block, btn);
            }
        };
        // Fase de captura en window: funciona siempre aunque el foco esté en la mesa, un botón o un desplegable
        window.addEventListener('keydown', this._keyboardHandler, true);
    }
}
