// js/models/Block.js
export class Block {
    constructor(type, id = null, observations = "") {
        this.id = id || 'block_' + Date.now() + Math.random().toString(36).substr(2, 9);
        this.type = type; // 'text', 'audio', 'response'
        this.startTime = "00:00";
        this.endTime = "00:00";
        this.observations = observations || "";
        this.editedBy = null; // { uid, name, action: 'añadido' | 'editado', updatedAt }
    }
}

export class TextBlock extends Block {
    constructor(content = "", id = null, speaker = "", lang = "es-ES", observations = "") {
        super('text', id, observations);
        this.content = content;
        this.speaker = speaker || "";
        this.lang = lang || "es-ES";
    }
}

export class ResponseBlock extends Block {
    constructor(interviewee = "", content = "", id = null, observations = "") {
        super('response', id, observations);
        this.interviewee = interviewee || "";
        this.content = content || "";
    }
}

export class AudioBlock extends Block {
    constructor(category, title = "", audioUrl = "", keyboardKey = "", id = null, maxDuration = 0, isFullProgram = false, loop = false, fadeIn = true, fadeOut = true, observations = "") {
        super('audio', id, observations);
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
