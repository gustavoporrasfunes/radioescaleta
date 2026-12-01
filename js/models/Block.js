// js/models/Block.js
export class Block {
    constructor(type, id = null) {
        this.id = id || 'block_' + Date.now() + Math.random().toString(36).substr(2, 9);
        this.type = type; // 'text', 'audio'
        this.startTime = "00:00";
        this.endTime = "00:00";
    }
}

export class TextBlock extends Block {
    constructor(content = "", id = null, speaker = "", lang = "es-ES") {
        super('text', id);
        this.content = content;
        this.speaker = speaker || "";
        this.lang = lang || "es-ES";
    }
}

export class AudioBlock extends Block {
    constructor(category, title = "", audioUrl = "", keyboardKey = "", id = null, maxDuration = 0, isFullProgram = false, loop = false, fadeIn = false, fadeOut = false) {
        super('audio', id);
        this.category = category; // 'sintonia', 'efecto', 'musica'
        this.title = title;
        this.audioUrl = audioUrl ? audioUrl.replace('res.cloudinary.com', 'res-1.cloudinary.com') : "";
        this.maxDuration = maxDuration;
        this.isBackground = false;
        this.isFullProgram = !!isFullProgram;
        this.loop = !!loop;
        this.fadeIn = !!fadeIn;
        this.fadeOut = !!fadeOut;
        this.keyboardKey = keyboardKey;
    }
}
