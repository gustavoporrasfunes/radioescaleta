// js/studio.js — Estudio en Directo (separado del editor)

import { authService } from './services/authService.js?v=2';
import { dbService } from './services/dbService.js?v=10';
import { setupUserProfile } from './utils/profileUI.js?v=12';
import { Program, DEFAULT_SOUNDBOARD } from './models/Program.js?v=5';
import { AudioBoard } from './components/AudioBoard.js?v=15';

const STUDIO_CLIENT_ID = 'studio_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now();
let studioUser = null;
let studioUserDisplayName = '';
let currentProgram = new Program();
let audioBoard = null;
let studioUnsubscribe = null;
let activeReaderBlockId = null;
let studioSoundsCache = [];

function canonicalStudioSignature(data) {
    if (!data) return '';
    return JSON.stringify({
        title: data.title || '',
        blocks: (data.blocks || []).map(b => ({ ...b })),
        soundboard: data.soundboard || []
    });
}

function applyRemoteStudioData(data) {
    if (!data) return;
    if (canonicalStudioSignature(data) === canonicalStudioSignature(currentProgram.toFirestore())) {
        return;
    }
    currentProgram = Program.fromFirestore(data);
    if (studioSoundsCache.length > 0) {
        Program.applyPreferredDefaultSounds(currentProgram, studioSoundsCache);
    }
    document.getElementById('programTitle').innerText = currentProgram.title;
    document.title = `🎙️ ${currentProgram.title} — Estudio`;
    renderEscaleta();
    if (audioBoard) {
        audioBoard.updateBoard(currentProgram.blocks);
    }
    initSoundboard();

    // Si el lector de texto está abierto con un bloque, actualizar su texto si cambió
    if (activeReaderBlockId) {
        const readerRow = document.getElementById('studio-text-reader-row');
        const contentDiv = document.getElementById('textReaderContent');
        const updatedBlock = currentProgram.blocks.find(b => b.id === activeReaderBlockId);
        if (readerRow && readerRow.style.display !== 'none' && contentDiv && updatedBlock) {
            let speakerHtml = '';
            if (updatedBlock.speaker) {
                speakerHtml = `<div style="margin-bottom:10px;padding:6px 14px;background:#e0f2fe;color:#0369a1;border-left:4px solid #0284c7;border-radius:4px;font-weight:700;font-size:14px;display:inline-block;"><i class="fa-solid fa-microphone-lines"></i> LOCUTOR/A: <span style="color:#0f172a;text-decoration:underline;">${updatedBlock.speaker}</span></div><br>`;
            }
            contentDiv.innerHTML = speakerHtml + (updatedBlock.content || '').replace(/</g, '&lt;').replace(/\n/g, '<br>');
        }
    }
}

// ──────────────────────────────────────────────
//  BOOTSTRAP
// ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const programId = urlParams.get('id');

    if (!programId) {
        Swal.fire('Sin programa', 'Abre el estudio desde el Editor, con un programa cargado.', 'warning')
            .then(() => window.location.href = 'dashboard.html');
        return;
    }

    let loadedFromCache = false;
    try {
        const cachedStr = sessionStorage.getItem(`prog_${programId}`) || localStorage.getItem(`prog_${programId}`);
        if (cachedStr) {
            const cachedData = JSON.parse(cachedStr);
            currentProgram = Program.fromFirestore(cachedData);
            document.getElementById('programTitle').innerText = currentProgram.title;
            document.title = `🎙️ ${currentProgram.title} — Estudio`;
            initStudio();
            loadedFromCache = true;
            console.log("⚡ Estudio renderizado instantáneamente desde caché");
        }
    } catch (_) {}

    authService.onAuthStateChanged(async (user) => {
        if (!user) { window.location.href = 'index.html'; return; }
        studioUser = user;
        studioUserDisplayName = user.displayName || '';

        dbService.saveUser(user).catch(() => {});

        const [profile, data] = await Promise.all([
            dbService.getUserProfile(user.uid).catch(() => null),
            dbService.getProgramById(programId).catch(() => null)
        ]);

        if (profile) {
            if (profile.displayName) studioUserDisplayName = profile.displayName;
            setupUserProfile(user, profile);
        }

        if (!data && !loadedFromCache) {
            Swal.fire('Error', 'No se encontró el programa.', 'error')
                .then(() => window.location.href = 'dashboard.html');
            return;
        }

        if (data) {
            try {
                sessionStorage.setItem(`prog_${programId}`, JSON.stringify(data));
                localStorage.setItem(`prog_${programId}`, JSON.stringify(data));
            } catch (_) {}

            if (!loadedFromCache) {
                currentProgram = Program.fromFirestore(data);
                document.getElementById('programTitle').innerText = currentProgram.title;
                document.title = `🎙️ ${currentProgram.title} — Estudio`;
                initStudio(user);
            } else {
                applyRemoteStudioData(data);
            }
        }

        if (!studioUnsubscribe) {
            studioUnsubscribe = dbService.subscribeToProgram(programId, (serverData, meta) => {
                if (!serverData || meta?.hasPendingWrites) return;
                if (serverData.lastModifiedBy?.clientId === STUDIO_CLIENT_ID) return;
                try {
                    sessionStorage.setItem(`prog_${programId}`, JSON.stringify(serverData));
                    localStorage.setItem(`prog_${programId}`, JSON.stringify(serverData));
                } catch (_) {}
                applyRemoteStudioData(serverData);
            });
        }

        // Asegurar que el botón W usa risas.wav de la biblioteca en lugar del efecto antiguo por defecto
        dbService.getSoundLibrary().then(sounds => {
            if (Array.isArray(sounds) && sounds.length > 0) {
                studioSoundsCache = sounds;
                if (Program.applyPreferredDefaultSounds(currentProgram, sounds)) {
                    initSoundboard();
                }
            }
        }).catch(() => {});
    });
});

// ──────────────────────────────────────────────
//  INICIALIZACIÓN DEL ESTUDIO
// ──────────────────────────────────────────────
function initStudio(user) {
    initVoices();
    renderEscaleta();
    initAudioBoard();
    initMixer();
    initSoundboard();
    initTimer();
    initRecording();
}

// ──────────────────────────────────────────────
//  TTS VOICES
// ──────────────────────────────────────────────
window.studioVoices = [];

function initVoices() {
    const populate = () => {
        const all = speechSynthesis.getVoices();
        window.studioVoices = all.filter(v =>
            v.lang.startsWith('es') || v.lang.startsWith('en') || v.lang.startsWith('fr') ||
            v.lang.startsWith('de') || v.lang.startsWith('it') || v.lang.startsWith('pt')
        );
        if (window.studioVoices.length === 0) {
            window.studioVoices = all; // fallback: all voices
        }
    };
    if (typeof speechSynthesis !== 'undefined') {
        if (speechSynthesis.onvoiceschanged !== undefined) {
            speechSynthesis.onvoiceschanged = populate;
        }
        setTimeout(populate, 300);
    }
}

/**
 * Opens a full-screen text popup with TTS controls.
 * block: { content, voiceURI, lang }
 */
window.openTextInAntena = function(block) {
    const readerRow = document.getElementById('studio-text-reader-row');
    const contentDiv = document.getElementById('textReaderContent');
    const voiceSel = document.getElementById('textReaderVoice');
    const btnPlay = document.getElementById('btnTextReaderPlay');
    const btnClose = document.getElementById('btnTextReaderClose');

    activeReaderBlockId = block?.id || null;
    if (voiceSel && !voiceSel.dataset.blurBound) {
        voiceSel.dataset.blurBound = '1';
        voiceSel.addEventListener('change', () => voiceSel.blur());
    }

    // Show row
    readerRow.style.display = 'flex';
    
    let speakerHtml = '';
    if (block.speaker) {
        speakerHtml = `<div style="margin-bottom:10px;padding:6px 14px;background:#e0f2fe;color:#0369a1;border-left:4px solid #0284c7;border-radius:4px;font-weight:700;font-size:14px;display:inline-block;"><i class="fa-solid fa-microphone-lines"></i> LOCUTOR/A: <span style="color:#0f172a;text-decoration:underline;">${block.speaker}</span></div><br>`;
    }
    contentDiv.innerHTML = speakerHtml + (block.content || '').replace(/</g, '&lt;').replace(/\n/g, '<br>');

    // Populate voices (prioritizing block.lang)
    const blockLang = (block.lang || 'es-ES').toLowerCase();
    const shortLang = blockLang.split('-')[0];
    const sortedVoices = [...window.studioVoices].sort((a, b) => {
        const aExact = a.lang.toLowerCase() === blockLang ? 0 : (a.lang.toLowerCase().startsWith(shortLang) ? 1 : 2);
        const bExact = b.lang.toLowerCase() === blockLang ? 0 : (b.lang.toLowerCase().startsWith(shortLang) ? 1 : 2);
        return aExact - bExact;
    });

    voiceSel.innerHTML = '';
    let hasVoices = false;
    let preselectedSet = false;
    sortedVoices.forEach(v => {
        hasVoices = true;
        const opt = document.createElement('option');
        opt.value = v.voiceURI;
        if (block.voiceURI && block.voiceURI === v.voiceURI) {
            opt.selected = true;
            preselectedSet = true;
        } else if (!block.voiceURI && !preselectedSet && v.lang.toLowerCase().startsWith(shortLang)) {
            opt.selected = true;
            preselectedSet = true;
        }
        opt.innerText = `${v.name} (${v.lang})`;
        voiceSel.appendChild(opt);
    });
    if (!hasVoices) voiceSel.innerHTML = '<option value="">Sin voces disponibles</option>';

    // Reset button UI if not currently speaking THIS block
    // Actually, to be safe, just reset the button and stop any previous speech
    if (window.speechSynthesis.speaking) window.speechSynthesis.cancel();
    btnPlay.innerHTML = '<i class="fa-solid fa-play"></i> Leer';
    btnPlay.style.background = '#4caf50';

    // Clear old listeners by cloning elements
    const newBtnPlay = btnPlay.cloneNode(true);
    btnPlay.parentNode.replaceChild(newBtnPlay, btnPlay);
    
    const newBtnClose = btnClose.cloneNode(true);
    btnClose.parentNode.replaceChild(newBtnClose, btnClose);

    newBtnClose.addEventListener('click', () => {
        readerRow.style.display = 'none';
        // Note: We do NOT stop TTS here, so it continues in the background
    });

    newBtnPlay.addEventListener('click', () => {
        if (window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
            newBtnPlay.innerHTML = '<i class="fa-solid fa-play"></i> Leer';
            newBtnPlay.style.background = '#4caf50';
            return;
        }

        const utterance = new SpeechSynthesisUtterance(block.content || '');
        utterance.lang = block.lang || 'es-ES';

        const selectedVoiceURI = voiceSel.value;
        const voice = window.studioVoices.find(v => v.voiceURI === selectedVoiceURI);
        if (voice) utterance.voice = voice;
        block.voiceURI = selectedVoiceURI;
        utterance.volume = Math.min(1.0, Math.max(0, (channelVolumes.voz || 1.0) * masterVol));

        utterance.onstart = () => {
            newBtnPlay.innerHTML = '<i class="fa-solid fa-stop"></i> Parar';
            newBtnPlay.style.background = '#d32f2f';
        };
        utterance.onend = utterance.onerror = () => {
            newBtnPlay.innerHTML = '<i class="fa-solid fa-play"></i> Leer';
            newBtnPlay.style.background = '#4caf50';
        };

        window.speechSynthesis.speak(utterance);
    });
};

// ──────────────────────────────────────────────
//  ESCALETA (solo lectura)
// ──────────────────────────────────────────────
function renderEscaleta() {
    const container = document.getElementById('studioEscaleta');
    container.innerHTML = '';

    if (!currentProgram.blocks || currentProgram.blocks.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#888;margin-top:30px;">La escaleta está vacía.</p>';
        return;
    }

    currentProgram.blocks.forEach(block => {
        const el = document.createElement('div');
        el.className = 'escaleta-block ' + block.type;
        if (block.type === 'audio' && block.category) el.classList.add(block.category);
        el.dataset.id = block.id;

        // Time badge
        const badge = document.createElement('span');
        badge.className = 'block-time-badge';
        badge.innerText = (block.startTime || '?') + ' → ' + (block.endTime || '?');
        el.appendChild(badge);

        if (block.type === 'text') {
            if (block.speaker) {
                const speakerBadge = document.createElement('span');
                speakerBadge.className = 'block-speaker-badge';
                speakerBadge.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> ${block.speaker}`;
                speakerBadge.style.cssText = 'font-size:11px;font-weight:700;color:#0284c7;background:#e0f2fe;padding:2px 8px;border-radius:10px;margin-right:8px;flex-shrink:0;';
                el.appendChild(speakerBadge);
            }
            if (block.lang && block.lang !== 'es-ES') {
                const langBadge = document.createElement('span');
                langBadge.innerText = block.lang.toUpperCase();
                langBadge.style.cssText = 'font-size:10px;font-weight:700;color:#4338ca;background:#e0e7ff;padding:2px 6px;border-radius:8px;margin-right:8px;flex-shrink:0;';
                el.appendChild(langBadge);
            }

            // Show first line as preview; click opens full text
            const preview = document.createElement('div');
            preview.className = 'block-content-preview';
            const previewTxt = (block.content || 'Texto vacío').replace(/\n/g, ' ');
            preview.innerText = previewTxt;
            preview.title = 'Haz clic para ver el texto completo';
            preview.addEventListener('click', () => {
                window.openTextInAntena(block);
            });
            el.appendChild(preview);
        } else if (block.type === 'response') {
            const respBadge = document.createElement('span');
            respBadge.className = 'block-response-badge';
            respBadge.innerHTML = `<i class="fa-solid fa-pause"></i> Esperar respuesta${block.interviewee ? ': ' + block.interviewee : ''}`;
            respBadge.style.cssText = 'font-size:11px;font-weight:700;color:#b45309;background:#fef3c7;border:1px solid #fde68a;padding:3px 10px;border-radius:10px;flex-shrink:0;';
            el.appendChild(respBadge);

            const respNote = document.createElement('div');
            respNote.className = 'block-content-text';
            respNote.innerText = block.content || 'Pausa para respuesta del entrevistado/a...';
            respNote.style.color = block.content ? '#334155' : '#94a3b8';
            el.appendChild(respNote);
        } else {
            const title = document.createElement('div');
            title.className = 'block-content-text';
            title.innerText = block.title || 'Audio';
            el.appendChild(title);

            // Category icon
            const icons = { sintonia: '🎙️', efectos: '⚡', musica: '🎵' };
            const ico = document.createElement('span');
            ico.innerText = icons[block.category] || '🔊';
            ico.style.fontSize = '1.2em';
            el.insertBefore(ico, title);

            // Botones interactivos para activar/desactivar Bucle, Fade In y Fade Out en directo
            const optionsWrap = document.createElement('div');
            optionsWrap.className = 'studio-audio-options';

            const optionDefs = [
                { key: 'loop', label: '🔁 Bucle', title: 'Activar o desactivar reproducción en bucle' },
                { key: 'fadeIn', label: '📈 Fade In', title: 'Activar o desactivar entrada suave (Fade In)' },
                { key: 'fadeOut', label: '📉 Fade Out', title: 'Activar o desactivar salida suave (Fade Out)' }
            ];

            optionDefs.forEach(opt => {
                const btnOpt = document.createElement('button');
                btnOpt.type = 'button';
                btnOpt.className = 'studio-opt-toggle' + (block[opt.key] ? ' active' : '');
                btnOpt.title = opt.title;
                btnOpt.setAttribute('aria-pressed', block[opt.key] ? 'true' : 'false');
                btnOpt.innerHTML = `<span class="studio-opt-pill"></span><span>${opt.label}</span>`;

                btnOpt.addEventListener('click', (e) => {
                    e.stopPropagation();
                    btnOpt.blur();
                    block[opt.key] = !block[opt.key];
                    btnOpt.classList.toggle('active', !!block[opt.key]);
                    btnOpt.setAttribute('aria-pressed', block[opt.key] ? 'true' : 'false');

                    if (audioBoard) {
                        if (opt.key === 'loop' && block.audioUrl && audioBoard.players[block.audioUrl]) {
                            audioBoard.players[block.audioUrl].loop = !!block.loop;
                        }
                        audioBoard.updateBlockBadges(block);
                    }

                    // Guardar el cambio en caché local y en Firestore en segundo plano
                    if (currentProgram && currentProgram.id) {
                        try {
                            currentProgram.lastModifiedBy = {
                                uid: studioUser?.uid || null,
                                name: studioUserDisplayName || studioUser?.displayName || 'Estudio',
                                clientId: STUDIO_CLIENT_ID,
                                updatedAt: new Date().toISOString()
                            };
                            const serialized = currentProgram.toFirestore();
                            sessionStorage.setItem(`prog_${currentProgram.id}`, JSON.stringify(serialized));
                            localStorage.setItem(`prog_${currentProgram.id}`, JSON.stringify(serialized));
                            dbService.saveProgram(serialized).catch(() => {});
                        } catch (_) {}
                    }
                });

                optionsWrap.appendChild(btnOpt);
            });

            el.appendChild(optionsWrap);
        }

        // Mostrar observaciones si el bloque tiene alguna anotación
        if (block.observations && block.observations.trim()) {
            const obsDiv = document.createElement('div');
            obsDiv.className = 'studio-block-observations';
            obsDiv.innerHTML = `<i class="fa-solid fa-note-sticky"></i> <span><b>Obs.:</b> ${block.observations.trim().replace(/</g, '&lt;')}</span>`;
            el.appendChild(obsDiv);
        }

        container.appendChild(el);
    });
}

// Highlight block in escaleta based on timer seconds
function highlightEscaletaBlock(currentSeconds) {
    import('./utils/timeUtils.js').then(module => {
        const els = document.querySelectorAll('#studioEscaleta .escaleta-block');
        els.forEach(el => {
            const block = currentProgram.blocks.find(b => b.id === el.dataset.id);
            if (block) {
                const start = module.timeToSeconds(block.startTime);
                const end = module.timeToSeconds(block.endTime || block.startTime);
                if (currentSeconds >= start && currentSeconds < end) {
                    el.classList.add('live-active');
                    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                } else {
                    el.classList.remove('live-active');
                }
            }
        });
    });
}

// ──────────────────────────────────────────────
//  BOTONERA DE AUDIO
// ──────────────────────────────────────────────
function initAudioBoard() {
    audioBoard = new AudioBoard('audioBoard');
    audioBoard.updateBoard(currentProgram.blocks);
}

// ──────────────────────────────────────────────
//  MESA DE MEZCLAS (Sintonías, Música y Master)
// ──────────────────────────────────────────────
const channelVolumes = { sintonia: 1.0, efectos: 1.0, musica: 1.0, voz: 1.0 };
let masterVol = 1.0;

function initMixer() {
    const mixerChannels = document.getElementById('mixerChannels');
    if (!mixerChannels) return;
    mixerChannels.innerHTML = '';

    const defs = [
        { key: 'sintonia', label: '🎙️ Sint.',  color: '#f43f5e', init: channelVolumes.sintonia },
        { key: 'musica',   label: '🎵 Mus.',    color: '#10b981', init: channelVolumes.musica },
    ];

    defs.forEach(def => {
        const ch = makeChannelEl(def.label, def.color, def.init, (v) => {
            channelVolumes[def.key] = v;
            // Update any currently-playing audio in this category
            if (audioBoard) {
                audioBoard.audioBlocks.filter(b => b.category === def.key && b.audioUrl).forEach(b => {
                    const p = audioBoard.players[b.audioUrl];
                    if (p && !p.paused) {
                        const factor = p._fadeFactor !== undefined ? p._fadeFactor : 1.0;
                        p.volume = Math.max(0, Math.min(1.0, v * masterVol * factor));
                    }
                });
            }
        });
        mixerChannels.appendChild(ch);
    });

    // Master (azul)
    const masterCh = makeChannelEl('MASTER', '#0284c7', masterVol, (v) => {
        masterVol = v;
        if (audioBoard) {
            Object.entries(audioBoard.players).forEach(([url, p]) => {
                const block = audioBoard.audioBlocks.find(b => b.audioUrl === url);
                if (block && p && !p.paused) {
                    const factor = p._fadeFactor !== undefined ? p._fadeFactor : 1.0;
                    p.volume = Math.max(0, Math.min(1.0, (channelVolumes[block.category] || 1.0) * v * factor));
                }
            });
        }
        Object.values(soundboardPlayers).forEach(p => {
            if (p && !p.paused) {
                const factor = p._fadeFactor !== undefined ? p._fadeFactor : 1.0;
                p.volume = Math.max(0, Math.min(1.0, (channelVolumes.efectos || 1.0) * v * factor));
            }
        });
        if (window.currentMicGainNode) {
            window.currentMicGainNode.gain.value = (channelVolumes.voz || 1.0) * v;
        }
    }, true);
    mixerChannels.appendChild(masterCh);

    // Sync AudioBoard channelVolumes
    if (audioBoard) {
        audioBoard.channelVolumes = channelVolumes;
        audioBoard._masterVol = masterVol;
    }
}

function makeChannelEl(label, color, initVol, onChange, isMaster = false) {
    const ch = document.createElement('div');
    ch.className = 'mixer-channel' + (isMaster ? ' master' : '');

    const volLabel = document.createElement('div');
    volLabel.className = 'ch-vol';
    volLabel.style.color = '#1e293b';
    volLabel.innerText = Math.round(initVol * 100) + '%';

    const fader = document.createElement('input');
    fader.type = 'range';
    fader.min = '0';
    fader.max = '100';
    fader.value = Math.round(initVol * 100);
    fader.style.accentColor = color;

    // Smooth fade animation helper
    let fadeAnim = null;
    const fadeTo = (targetPct, durationMs = 800) => {
        if (fadeAnim) clearInterval(fadeAnim);
        const startPct = parseInt(fader.value);
        const diff = targetPct - startPct;
        if (diff === 0) return;
        const steps = Math.ceil(durationMs / 30);
        let step = 0;
        fadeAnim = setInterval(() => {
            step++;
            const newPct = Math.round(startPct + (diff * step / steps));
            fader.value = newPct;
            const v = newPct / 100;
            onChange(v);
            volLabel.innerText = newPct + '%';
            if (step >= steps) {
                clearInterval(fadeAnim);
                fadeAnim = null;
            }
        }, 30);
    };

    fader.addEventListener('input', e => {
        if (fadeAnim) { clearInterval(fadeAnim); fadeAnim = null; }
        const v = parseInt(e.target.value) / 100;
        onChange(v);
        volLabel.innerText = e.target.value + '%';
    });
    // Evitar que el slider capture el foco tras ajustarlo y bloquee atajos de teclado
    fader.addEventListener('change', () => fader.blur());
    fader.addEventListener('pointerup', () => fader.blur());

    // Preset buttons column (next to fader)
    const presets = document.createElement('div');
    presets.style.cssText = 'display:flex;flex-direction:column;justify-content:space-between;height:75px;';

    const makePreset = (pct, icon, title) => {
        const b = document.createElement('button');
        b.title = title;
        b.innerText = icon;
        b.style.cssText = 'font-size:8.5px;padding:2px 3px;border-radius:4px;border:1px solid #cbd5e1;cursor:pointer;background:#ffffff;color:#475569;font-weight:700;line-height:1.1;width:22px;text-align:center;';
        b.addEventListener('click', () => {
            b.blur();
            fadeTo(pct);
        });
        return b;
    };

    presets.appendChild(makePreset(100, '100', 'Subir a 100%'));
    presets.appendChild(makePreset(75,  '75',  'Subir a 75%'));
    presets.appendChild(makePreset(50,  '50',  'Subir a 50%'));
    presets.appendChild(makePreset(25,  '25',  'Bajar a 25%'));
    presets.appendChild(makePreset(0,   '▼0',  'Fade out a 0%'));

    const name = document.createElement('div');
    name.className = 'ch-name';
    name.style.color = isMaster ? '#0284c7' : '#334155';
    name.innerText = label;

    // Wrapper to put fader and presets side by side
    const faderWrap = document.createElement('div');
    faderWrap.style.cssText = 'display:flex;flex-direction:row;align-items:center;gap:3px;margin:4px 0;';
    faderWrap.appendChild(fader);
    faderWrap.appendChild(presets);

    ch.appendChild(volLabel);
    ch.appendChild(faderWrap);
    ch.appendChild(name);
    return ch;
}

// ──────────────────────────────────────────────
//  BOTONERA DE EFECTOS (Soundboard 6 pads en directo)
// ──────────────────────────────────────────────
const soundboardPlayers = {};
let activeSoundboardPads = [];
let soundboardKeyboardAttached = false;

function isStudioTextEditingTarget(target) {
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

function resolvePressedPadKey(e) {
    if (e.key && e.key.length === 1) {
        return e.key.toUpperCase();
    }
    if (e.code) {
        if (/^Key([A-Z])$/.test(e.code)) return e.code.slice(3).toUpperCase();
        if (/^(?:Digit|Numpad)([0-9])$/.test(e.code)) return e.code.replace(/^(?:Digit|Numpad)/, '');
    }
    return (e.key || '').toUpperCase();
}

function attachSoundboardKeyboardListener() {
    if (soundboardKeyboardAttached) return;
    soundboardKeyboardAttached = true;

    const DEFAULT_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y'];
    // Captura global en window: funciona siempre aunque el alumnado haya tocado la mesa, presets o el selector de voz
    window.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (isStudioTextEditingTarget(e.target)) return;
        if (!activeSoundboardPads || activeSoundboardPads.length === 0) return;

        const pressedKey = resolvePressedPadKey(e);
        if (!pressedKey) return;

        let padIndex = activeSoundboardPads.findIndex((p, idx) => {
            const assignedKey = (p.key || DEFAULT_KEYS[idx] || 'Q').toUpperCase();
            return assignedKey === pressedKey;
        });

        // Respaldo con e.code (ej. KeyQ aunque el diseño de teclado varíe)
        if (padIndex === -1 && e.code && /^Key([A-Z])$/.test(e.code)) {
            const codeChar = e.code.slice(3).toUpperCase();
            padIndex = activeSoundboardPads.findIndex((p, idx) => {
                const assignedKey = (p.key || DEFAULT_KEYS[idx] || 'Q').toUpperCase();
                return assignedKey === codeChar;
            });
        }

        if (padIndex !== -1) {
            e.preventDefault();
            const btn = document.getElementById(`studio-pad-${padIndex}`);
            if (btn) {
                btn.classList.add('pressed');
                setTimeout(() => btn.classList.remove('pressed'), 120);
                triggerSoundboardPad(activeSoundboardPads[padIndex], padIndex, btn);
            }
        }
    }, true);
}

function initSoundboard() {
    const container = document.getElementById('studioSoundboardGrid');
    if (!container) return;
    container.innerHTML = '';

    const DEFAULT_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y'];
    const pads = (currentProgram.soundboard && currentProgram.soundboard.length === 6)
        ? currentProgram.soundboard
        : DEFAULT_SOUNDBOARD;
    activeSoundboardPads = pads;

    pads.forEach((pad, index) => {
        const assignedKey = (pad.key && !/^[1-6]$/.test(pad.key) && !/^F[1-6]$/i.test(pad.key))
            ? pad.key
            : (DEFAULT_KEYS[index] || 'Q');
        pad.key = assignedKey;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'studio-soundboard-pad';
        btn.id = `studio-pad-${index}`;
        btn.dataset.padIndex = index;
        btn.dataset.key = assignedKey.toUpperCase();
        btn.style.setProperty('--pad-color', pad.color || '#ef4444');
        btn.title = `Efecto ${index + 1}: ${pad.name} (Tecla: ${assignedKey}). Clic o tecla para activar/desactivar`;

        btn.innerHTML = `
            <span class="pad-key-badge">${assignedKey}</span>
            <div class="pad-icon"><i class="fa-solid ${pad.icon || 'fa-bolt'}"></i></div>
            <div class="pad-label">${pad.name || 'Efecto ' + (index + 1)}</div>
        `;

        const existingPlayer = soundboardPlayers[`pad_${index}`];
        if (existingPlayer && !existingPlayer.paused) {
            btn.classList.add('playing');
            if (existingPlayer._isFadingOut) btn.classList.add('fading-out');
        }

        btn.addEventListener('click', () => {
            btn.blur();
            triggerSoundboardPad(pad, index, btn);
        });

        container.appendChild(btn);
    });

    attachSoundboardKeyboardListener();
}

function clearSoundboardFade(player) {
    if (!player) return;
    if (player._fadeInterval) {
        clearInterval(player._fadeInterval);
        player._fadeInterval = null;
    }
    player._isFadingOut = false;
}

function applySoundboardVolume(player) {
    if (!player) return;
    const fxVol = (channelVolumes.efectos !== undefined ? channelVolumes.efectos : 1.0) * masterVol;
    const factor = player._fadeFactor !== undefined ? player._fadeFactor : 1.0;
    player.volume = Math.max(0, Math.min(1.0, fxVol * factor));
}

function stopSoundboardPadImmediate(player, btn) {
    if (!player) return;
    clearSoundboardFade(player);
    player.pause();
    player.currentTime = 0;
    player._fadeFactor = 1.0;
    if (btn) btn.classList.remove('playing', 'fading-out');
}

function fadeOutSoundboardPad(player, btn, durationMs = 900) {
    if (!player) return;
    clearSoundboardFade(player);
    player._isFadingOut = true;
    if (btn) btn.classList.add('fading-out');

    const remainingMs = Number.isFinite(player.duration) && player.duration > 0
        ? Math.max(120, (player.duration - player.currentTime) * 1000)
        : durationMs;
    const dur = Math.max(120, Math.min(durationMs, remainingMs));
    const startFactor = player._fadeFactor !== undefined ? player._fadeFactor : 1.0;
    const startTime = Date.now();

    player._fadeInterval = setInterval(() => {
        if (player.paused) {
            stopSoundboardPadImmediate(player, btn);
            return;
        }
        const progress = Math.min(1.0, (Date.now() - startTime) / dur);
        // Curva cuadrática suave para evitar cortes bruscos
        player._fadeFactor = Math.max(0.0, startFactor * Math.pow(1.0 - progress, 2));
        applySoundboardVolume(player);
        if (progress >= 1.0) {
            stopSoundboardPadImmediate(player, btn);
        }
    }, 25);
}

function triggerSoundboardPad(pad, index, btn) {
    if (!pad || !pad.url) {
        console.warn('Pad sin audio asignado');
        return;
    }

    const soundUrl = (pad.url || '').replace('res.cloudinary.com', 'res-1.cloudinary.com');
    const playerKey = `pad_${index}`;

    let player = soundboardPlayers[playerKey];

    // TOGGLE: Si el sonido ya está sonando, detenerlo con un ligero fade out (2º toque corta en seco)
    if (player && !player.paused) {
        if (player._isFadingOut) {
            stopSoundboardPadImmediate(player, btn);
            return;
        }
        fadeOutSoundboardPad(player, btn, 900);
        return;
    }

    if (!player) {
        player = new Audio(soundUrl);
        soundboardPlayers[playerKey] = player;

        // Si Firefox / Web Audio está activo y hay stream destination
        if (audioBoard && audioBoard.audioContext && audioBoard.streamDestination) {
            try {
                audioBoard._connectPlayerToContext(player);
            } catch (err) {
                console.warn("Web Audio connect error for pad:", err);
            }
        }
    } else if (player.src !== soundUrl && !player.src.endsWith(soundUrl)) {
        player.src = soundUrl;
    }

    clearSoundboardFade(player);
    player._fadeFactor = 1.0;
    applySoundboardVolume(player);
    player.currentTime = 0;

    btn.classList.remove('fading-out');
    btn.classList.add('playing');

    player.ontimeupdate = () => {
        if (!player._isFadingOut && !player.paused && Number.isFinite(player.duration) && player.duration > 2.5) {
            const remaining = player.duration - player.currentTime;
            if (remaining > 0.05 && remaining <= 1.0) {
                fadeOutSoundboardPad(player, btn, Math.max(250, remaining * 1000));
            }
        }
    };

    player.onended = () => {
        clearSoundboardFade(player);
        player._fadeFactor = 1.0;
        btn.classList.remove('playing', 'fading-out');
    };
    player.onerror = () => {
        clearSoundboardFade(player);
        player._fadeFactor = 1.0;
        btn.classList.remove('playing', 'fading-out');
    };

    player.play().catch(err => {
        console.warn('Error al reproducir audio de botonera:', err);
        clearSoundboardFade(player);
        player._fadeFactor = 1.0;
        btn.classList.remove('playing', 'fading-out');
    });
}

// ──────────────────────────────────────────────
//  CRONÓMETRO
// ──────────────────────────────────────────────
let timerInterval = null;
let timerSeconds = 0;
const timerDisplay = () => document.getElementById('studioTimerDisplay');
const onAirBadge = () => document.getElementById('onAirBadge');

function initTimer() {
    const btnPlay = document.getElementById('btnTimerPlay');
    const btnReset = document.getElementById('btnTimerReset');

    btnPlay.addEventListener('click', () => {
        if (timerInterval) {
            // PAUSE
            clearInterval(timerInterval);
            timerInterval = null;
            btnPlay.innerHTML = '<i class="fa-solid fa-play" style="margin-left:4px;"></i>';
            onAirBadge().classList.remove('visible');
        } else {
            if (timerSeconds === 0) {
                // 5-second countdown
                let countdown = 5;
                let preTimer = null;
                Swal.fire({
                    title: '¡Preparados!',
                    html: '<div style="font-size:4em;font-weight:bold;color:#ff9800;" id="countdownNumber">5</div><p>Comenzando emisión...</p>',
                    showCancelButton: true,
                    cancelButtonText: 'Cancelar',
                    showConfirmButton: false,
                    allowOutsideClick: false,
                    didOpen: () => {
                        const num = document.getElementById('countdownNumber');
                        preTimer = setInterval(() => {
                            countdown--;
                            if (countdown > 0) { num.innerText = countdown; }
                            else { clearInterval(preTimer); Swal.close(); }
                        }, 1000);
                    },
                    willClose: () => { if (preTimer) clearInterval(preTimer); }
                }).then(result => {
                    if (result.dismiss !== Swal.DismissReason.cancel) startRealTimer();
                });
            } else {
                startRealTimer();
            }
        }
    });

    btnReset.addEventListener('click', () => {
        clearInterval(timerInterval);
        timerInterval = null;
        timerSeconds = 0;
        timerDisplay().innerText = '00:00';
        onAirBadge().classList.remove('visible');
        document.getElementById('btnTimerPlay').innerHTML = '<i class="fa-solid fa-play" style="margin-left:4px;"></i>';
    });
}

function startRealTimer() {
    const btnPlay = document.getElementById('btnTimerPlay');
    btnPlay.innerHTML = '<i class="fa-solid fa-pause"></i>';
    onAirBadge().classList.add('visible');

    timerInterval = setInterval(() => {
        timerSeconds++;
        const m = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
        const s = String(timerSeconds % 60).padStart(2, '0');
        timerDisplay().innerText = `${m}:${s}`;

        highlightEscaletaBlock(timerSeconds);
        if (audioBoard) audioBoard.highlightLiveBlocks(timerSeconds);
    }, 1000);
}

// ──────────────────────────────────────────────
//  GRABACIÓN DE PODCAST
// ──────────────────────────────────────────────
function getSupportedMimeType() {
    const types = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg'
    ];
    for (const t of types) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) {
            return t;
        }
    }
    return '';
}

function initRecording() {
    let mediaRecorder = null;
    let recordedChunks = [];
    let streamRef = null;
    let micStreamRef = null;

    const btn = document.getElementById('btnRecordPodcast');
    if (!btn) return;

    const isFirefox = navigator.userAgent.toLowerCase().includes('firefox');

    btn.addEventListener('click', async () => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
            btn.innerHTML = '<i class="fa-solid fa-circle-dot"></i> REC';
            btn.classList.remove('recording');
            return;
        }

        try {
            let finalAudioStream = null;
            const mimeType = getSupportedMimeType();

            if (isFirefox) {
                // Modo Firefox: Web Audio API (Botonera) + Micrófono
                const swalRes = await Swal.fire({
                    title: '🎙️ Grabación en Directo',
                    html: `
                        <div style="text-align:left; font-size: 14px; line-height: 1.5;">
                            <p>Firefox no admite captura de audio de pestañas directamente. Grabaremos utilizando la <b>mesa de mezcla del estudio</b> combinada con tu <b>micrófono</b>:</p>
                            <ul style="margin: 10px 0 15px 20px; padding: 0;">
                                <li>🔊 <b>Botonera de sonidos:</b> Sintonías, efectos y música se capturan en alta fidelidad.</li>
                                <li>🎙️ <b>Micrófono:</b> Para capturar tu voz en directo.</li>
                            </ul>
                            <div style="background: #f8f9fa; border: 1px solid #e9ecef; border-radius: 8px; padding: 10px 14px; margin-top: 10px;">
                                <label style="display:flex; align-items:center; gap:10px; cursor:pointer; font-weight: 600; color: #333;">
                                    <input type="checkbox" id="swalFirefoxMic" checked style="width: 18px; height: 18px; accent-color: #f06292;">
                                    Activar mi micrófono para hablar
                                </label>
                            </div>
                        </div>
                    `,
                    icon: 'info',
                    showCancelButton: true,
                    confirmButtonText: '¡Comenzar grabación!',
                    cancelButtonText: 'Cancelar',
                    confirmButtonColor: '#d32f2f',
                    preConfirm: () => {
                        const cb = document.getElementById('swalFirefoxMic');
                        return { useMic: cb ? cb.checked : true };
                    }
                });

                if (!swalRes.isConfirmed) return;

                const useMic = swalRes.value.useMic;

                // Inicializar Web Audio de la botonera
                if (audioBoard) {
                    audioBoard.getAudioContext();
                    audioBoard.getRecordingStream();
                }
                const actx = audioBoard ? audioBoard.getAudioContext() : new (window.AudioContext || window.webkitAudioContext)();
                let dest = audioBoard ? audioBoard.streamDestination : null;
                if (!dest) {
                    dest = actx.createMediaStreamDestination();
                }

                if (useMic) {
                    try {
                        micStreamRef = await navigator.mediaDevices.getUserMedia({
                            audio: {
                                echoCancellation: true,
                                noiseSuppression: true,
                                autoGainControl: true
                            }
                        });
                        const micSource = actx.createMediaStreamSource(micStreamRef);
                        const micGain = actx.createGain();
                        micGain.gain.value = (channelVolumes.voz || 1.0) * masterVol;
                        window.currentMicGainNode = micGain;
                        micSource.connect(micGain);
                        micGain.connect(dest);
                    } catch (micErr) {
                        console.warn("Permiso de micrófono no concedido o error:", micErr);
                        Swal.fire({
                            icon: 'warning',
                            title: 'Micrófono no disponible',
                            text: 'No se pudo acceder al micrófono. Se grabarán únicamente los sonidos de la botonera.',
                            timer: 3500,
                            toast: true,
                            position: 'top-end',
                            showConfirmButton: false
                        });
                    }
                }

                finalAudioStream = dest.stream;

            } else {
                // Modo Chromium / Chrome: getDisplayMedia con la pestaña actual
                const swalRes = await Swal.fire({
                    title: '🎙️ Grabación de Programa',
                    html: `
                        <div style="text-align:left; font-size: 14px; line-height: 1.5;">
                            <p>Para capturar el audio de esta ventana/pestaña:</p>
                            <ol style="margin: 8px 0 12px 20px; padding: 0;">
                                <li>En el diálogo de Chrome, selecciona la pestaña <b>"Esta pestaña"</b> (o la pestaña del Estudio).</li>
                                <li>Asegúrate de marcar abajo <b>"Compartir audio de la pestaña"</b>.</li>
                                <li>Haz clic en <b>"Compartir"</b>.</li>
                            </ol>
                            <div style="background: #f8f9fa; border: 1px solid #e9ecef; border-radius: 8px; padding: 10px 14px; margin-top: 10px;">
                                <label style="display:flex; align-items:center; gap:10px; cursor:pointer; font-weight: 600; color: #333;">
                                    <input type="checkbox" id="swalChromeMic" style="width: 18px; height: 18px; accent-color: #f06292;">
                                    Incluir también mi voz desde el micrófono
                                </label>
                            </div>
                        </div>
                    `,
                    icon: 'info',
                    showCancelButton: true,
                    confirmButtonText: 'Entendido, ¡a grabar!',
                    cancelButtonText: 'Cancelar',
                    confirmButtonColor: '#d32f2f',
                    preConfirm: () => {
                        const cb = document.getElementById('swalChromeMic');
                        return { useMic: cb ? cb.checked : false };
                    }
                });

                if (!swalRes.isConfirmed) return;

                const useMic = swalRes.value.useMic;

                // Capturar pestaña actual
                const displayMediaOptions = {
                    video: { displaySurface: 'browser' },
                    audio: {
                        echoCancellation: false,
                        noiseSuppression: false,
                        autoGainControl: false,
                        systemAudio: 'include'
                    },
                    preferCurrentTab: true,
                    selfBrowserSurface: 'include',
                    systemAudio: 'include'
                };

                const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);
                streamRef = stream;

                const audioTracks = stream.getAudioTracks();
                if (audioTracks.length === 0) {
                    stream.getTracks().forEach(t => t.stop());
                    streamRef = null;
                    Swal.fire({
                        title: 'Sin audio detectado',
                        text: "No activaste la casilla 'Compartir audio de la pestaña'. Por favor, vuelve a pulsar REC y asegúrate de marcarla.",
                        icon: 'warning'
                    });
                    return;
                }

                // Desactivar video track para no malgastar recursos
                stream.getVideoTracks().forEach(t => { t.enabled = false; });

                if (useMic) {
                    try {
                        micStreamRef = await navigator.mediaDevices.getUserMedia({
                            audio: {
                                echoCancellation: true,
                                noiseSuppression: true,
                                autoGainControl: true
                            }
                        });

                        const actx = new (window.AudioContext || window.webkitAudioContext)();
                        const dest = actx.createMediaStreamDestination();

                        const tabSource = actx.createMediaStreamSource(new MediaStream(audioTracks));
                        tabSource.connect(dest);

                        const micSource = actx.createMediaStreamSource(micStreamRef);
                        const micGain = actx.createGain();
                        micGain.gain.value = (channelVolumes.voz || 1.0) * masterVol;
                        window.currentMicGainNode = micGain;
                        micSource.connect(micGain);
                        micGain.connect(dest);

                        finalAudioStream = dest.stream;
                    } catch (micErr) {
                        console.warn("No se pudo capturar el micrófono en Chrome, usando solo audio de pestaña:", micErr);
                        finalAudioStream = new MediaStream(audioTracks);
                    }
                } else {
                    finalAudioStream = new MediaStream(audioTracks);
                }

                // Si el usuario detiene el stream desde la barra nativa del navegador
                audioTracks[0].onended = () => {
                    if (mediaRecorder && mediaRecorder.state === 'recording') {
                        mediaRecorder.stop();
                        btn.innerHTML = '<i class="fa-solid fa-circle-dot"></i> REC';
                        btn.classList.remove('recording');
                    }
                };
            }

            // Iniciar MediaRecorder
            recordedChunks = [];
            mediaRecorder = mimeType 
                ? new MediaRecorder(finalAudioStream, { mimeType })
                : new MediaRecorder(finalAudioStream);

            mediaRecorder.ondataavailable = e => {
                if (e.data.size > 0) recordedChunks.push(e.data);
            };

            mediaRecorder.onstop = () => {
                const ext = mimeType.includes('ogg') ? '.ogg' : '.webm';
                const type = mimeType || 'audio/webm';
                const blob = new Blob(recordedChunks, { type });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = url;
                a.download = (currentProgram.title || 'Podcast') + ext;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
                recordedChunks = [];

                if (streamRef) {
                    streamRef.getTracks().forEach(t => t.stop());
                    streamRef = null;
                }
                if (micStreamRef) {
                    micStreamRef.getTracks().forEach(t => t.stop());
                    micStreamRef = null;
                }
                window.currentMicGainNode = null;

                Swal.fire('¡Podcast guardado!', `Se ha descargado el archivo ${ext} del programa.`, 'success');
            };

            mediaRecorder.start();
            btn.innerHTML = '<i class="fa-solid fa-stop"></i> STOP';
            btn.classList.add('recording');

        } catch (err) {
            console.error(err);
            if (streamRef) {
                streamRef.getTracks().forEach(t => t.stop());
                streamRef = null;
            }
            if (micStreamRef) {
                micStreamRef.getTracks().forEach(t => t.stop());
                micStreamRef = null;
            }
            window.currentMicGainNode = null;

            if (err && err.name !== 'NotAllowedError') {
                Swal.fire('Grabación cancelada', 'No se pudo iniciar la captura de audio.', 'warning');
            }
        }
    });
}
