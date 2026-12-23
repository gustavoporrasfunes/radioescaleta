// js/models/Program.js
import { TextBlock, AudioBlock, ResponseBlock } from "./Block.js?v=2";

export const DEFAULT_SOUNDBOARD = [
    { id: 'sb_1', key: 'Q', name: 'Aplausos', url: './assets/sounds/efectos/Aplausos1.mp3', color: '#e53935', icon: 'fa-hands-clapping' },
    { id: 'sb_2', key: 'W', name: 'Risas', url: './assets/sounds/efectos/Cartoon2.mp3', color: '#00acc1', icon: 'fa-face-laugh' },
    { id: 'sb_3', key: 'E', name: 'Campanas', url: './assets/sounds/efectos/Campanas.mp3', color: '#fb8c00', icon: 'fa-bell' },
    { id: 'sb_4', key: 'R', name: 'Alarma', url: './assets/sounds/efectos/Alarma2.mp3', color: '#7cb342', icon: 'fa-triangle-exclamation' },
    { id: 'sb_5', key: 'T', name: 'Golpe', url: './assets/sounds/efectos/Golpe.mp3', color: '#8e24aa', icon: 'fa-burst' },
    { id: 'sb_6', key: 'Y', name: 'Clank', url: './assets/sounds/efectos/Clank1.mp3', color: '#1e40af', icon: 'fa-bolt' }
];

export class Program {
    constructor(title = "Mi Programa de Radio", ownerId = null) {
        this.id = null;
        this.title = title;
        this.ownerId = ownerId;
        this.blocks = [];
        this.soundboard = JSON.parse(JSON.stringify(DEFAULT_SOUNDBOARD));
        this.collaborators = {};
        this.createdAt = new Date().toISOString();
        this.lastModifiedBy = null;
    }

    addBlock(block) {
        this.blocks.push(block);
    }

    removeBlock(blockId) {
        this.blocks = this.blocks.filter(b => b.id !== blockId);
    }

    updateBlockOrder(newOrderIds) {
        const newBlocks = [];
        newOrderIds.forEach(id => {
            const block = this.blocks.find(b => b.id === id);
            if (block) newBlocks.push(block);
        });
        this.blocks = newBlocks;
    }

    toFirestore() {
        const data = {
            id: this.id,
            title: this.title,
            ownerId: this.ownerId,
            blocks: this.blocks.map(b => ({...b})), // Simplificar para firestore
            soundboard: this.soundboard || DEFAULT_SOUNDBOARD,
            collaborators: this.collaborators,
            createdAt: this.createdAt
        };
        if (this.lastModifiedBy) {
            data.lastModifiedBy = this.lastModifiedBy;
        }
        return data;
    }

    static applyPreferredDefaultSounds(program, soundsList = []) {
        if (!program || !Array.isArray(program.soundboard) || !Array.isArray(soundsList) || soundsList.length === 0) {
            return false;
        }
        const padW = program.soundboard.find((p, idx) => idx === 1 || (p.key && p.key.toUpperCase() === 'W') || p.id === 'sb_2');
        if (!padW) return false;

        const curUrl = String(padW.url || '').trim();
        const isStillDefaultRisas = !curUrl || curUrl === './assets/sounds/efectos/Cartoon2.mp3' || curUrl.endsWith('/Cartoon2.mp3');
        if (!isStillDefaultRisas) return false;

        const norm = s => String(s || '').trim().toLowerCase();
        const risasMatch =
            soundsList.find(s => /^risas(\.(wav|mp3|ogg|m4a))?$/.test(norm(s.title))) ||
            soundsList.find(s => norm(s.url).includes('/risas') || norm(s.url).includes('risas.')) ||
            soundsList.find(s => norm(s.title).startsWith('risas'));

        if (risasMatch && risasMatch.url) {
            const resolvedUrl = risasMatch.url.replace('res.cloudinary.com', 'res-1.cloudinary.com');
            if (padW.url !== resolvedUrl) {
                padW.url = resolvedUrl;
                return true;
            }
        }
        return false;
    }

    static fromFirestore(data) {
        const p = new Program(data.title, data.ownerId);
        p.id = data.id;
        p.lastModifiedBy = data.lastModifiedBy || null;
        const DEFAULT_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y'];
        if (data.soundboard && data.soundboard.length === 6) {
            p.soundboard = data.soundboard.map((item, idx) => {
                let key = item.key;
                if (!key || /^[1-6]$/.test(key) || /^F[1-6]$/i.test(key)) {
                    key = DEFAULT_KEYS[idx] || 'Q';
                }
                return { ...item, key: key.toUpperCase() };
            });
        } else {
            p.soundboard = JSON.parse(JSON.stringify(DEFAULT_SOUNDBOARD));
        }
        p.collaborators = data.collaborators || {};
        p.createdAt = data.createdAt || new Date().toISOString();
        
        p.blocks = (data.blocks || []).map(bData => {
            let block;
            if (bData.type === 'text') {
                block = new TextBlock(bData.content, bData.id, bData.speaker || "", bData.lang || "es-ES", bData.observations || "");
            } else if (bData.type === 'response') {
                block = new ResponseBlock(bData.interviewee || "", bData.content || "", bData.id, bData.observations || "");
            } else if (bData.type === 'audio') {
                block = new AudioBlock(
                    bData.category, 
                    bData.title, 
                    bData.audioUrl ? bData.audioUrl.replace(".ogg", ".mp3") : "", 
                    bData.keyboardKey, 
                    bData.id, 
                    bData.maxDuration || 0,
                    !!bData.isFullProgram,
                    !!bData.loop,
                    bData.fadeIn !== undefined ? !!bData.fadeIn : false,
                    bData.fadeOut !== undefined ? !!bData.fadeOut : false,
                    bData.observations || ""
                );
            }
            if (block) {
                block.startTime = bData.startTime || "00:00";
                block.endTime = bData.endTime || bData.duration || "00:00";
                block.observations = bData.observations || "";
                block.editedBy = bData.editedBy ? { ...bData.editedBy } : null;
                if (block.type === 'audio') {
                    block.isBackground = !!bData.isBackground;
                    block.isFullProgram = !!bData.isFullProgram;
                    block.loop = !!bData.loop;
                    block.fadeIn = bData.fadeIn !== undefined ? !!bData.fadeIn : false;
                    block.fadeOut = bData.fadeOut !== undefined ? !!bData.fadeOut : false;
                } else if (block.type === 'text') {
                    block.lang = bData.lang || 'es-ES';
                    if (bData.voiceURI) block.voiceURI = bData.voiceURI;
                }
            }
            return block;
        });
        return p;
    }
}
