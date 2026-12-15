// js/utils/pdfGenerator.js

export function downloadPDF(elementId, filename = "escaleta.pdf") {
    const element = document.getElementById(elementId);
    if (!element) return;

    // Clonamos para limpiar estilos de drag and drop o botones de borrar
    const clone = element.cloneNode(true);
    
    // 1. Extraer los nombres de locutores y formatear bloques de texto ANTES de convertir inputs
    const originalTextBlocks = element.querySelectorAll('.escaleta-block.text');
    const clonedTextBlocks = clone.querySelectorAll('.escaleta-block.text');

    clonedTextBlocks.forEach((block, idx) => {
        const origBlock = originalTextBlocks[idx];
        const speakerInput = origBlock ? origBlock.querySelector('.speaker-input') : null;
        const speakerName = speakerInput ? speakerInput.value.trim() : '';

        // Eliminar fila interactiva de edición de locutor
        const speakerRow = block.querySelector('.speaker-row');
        if (speakerRow) speakerRow.remove();

        // Crear cabecera destacada del locutor/a para el PDF
        const speakerHeader = document.createElement('div');
        speakerHeader.style.cssText = 'background: #f0f9ff; color: #0369a1; border: 1px solid #bae6fd; border-left: 5px solid #0284c7; padding: 6px 12px; border-radius: 4px; font-weight: bold; font-size: 13px; margin-bottom: 8px; display: block;';
        speakerHeader.innerHTML = `<span>🎙️ LOCUTOR/A (RESPONSABLE):</span> <span style="color: #0f172a; text-decoration: underline; margin-left: 4px;">${speakerName ? speakerName : 'No asignado'}</span>`;

        const contentPreview = block.querySelector('.text-preview') || block.querySelector('.block-content');
        if (contentPreview && contentPreview.parentNode) {
            contentPreview.parentNode.insertBefore(speakerHeader, contentPreview);
        }
    });

    // 1b. Formatear bloques de espacio para respuesta
    const originalRespBlocks = element.querySelectorAll('.escaleta-block.response');
    const clonedRespBlocks = clone.querySelectorAll('.escaleta-block.response');

    clonedRespBlocks.forEach((block, idx) => {
        const origBlock = originalRespBlocks[idx];
        const whoInput = origBlock ? origBlock.querySelector('.response-interviewee-input') : null;
        const noteInput = origBlock ? origBlock.querySelector('.response-content-input') : null;
        const whoName = whoInput ? whoInput.value.trim() : '';
        const respNote = noteInput ? noteInput.value.trim() : '';

        const headerRow = block.querySelector('.response-header-row');
        if (headerRow) headerRow.remove();
        const clonedNoteInput = block.querySelector('.response-content-input');
        if (clonedNoteInput) clonedNoteInput.remove();

        const respBox = document.createElement('div');
        respBox.style.cssText = 'background: #fffbeb; color: #92400e; border: 1px dashed #fbbf24; border-left: 5px solid #f59e0b; padding: 8px 12px; border-radius: 6px; font-size: 13px;';
        respBox.innerHTML = `<b>⏸️ ESPACIO PARA RESPUESTA (ESPERAR AL ENTREVISTADO)</b>` +
            (whoName ? ` — <span>Entrevistado/a: <b>${whoName.replace(/</g, '&lt;')}</b></span>` : '') +
            (respNote ? `<div style="margin-top:4px; color:#451a03;">${respNote.replace(/</g, '&lt;')}</div>` : '');

        const obsRow = block.querySelector('.block-observations-row');
        if (obsRow && obsRow.parentNode) {
            obsRow.parentNode.insertBefore(respBox, obsRow);
        } else {
            const centerCol = block.children[2] || block;
            centerCol.appendChild(respBox);
        }
    });

    // 1c. Observaciones: mostrar solo si tienen contenido escrito; si están vacías, omitir por completo
    const originalObsRows = element.querySelectorAll('.block-observations-row');
    const clonedObsRows = clone.querySelectorAll('.block-observations-row');

    clonedObsRows.forEach((obsRow, idx) => {
        const origRow = originalObsRows[idx];
        const origTextarea = origRow ? origRow.querySelector('.block-observations-input') : null;
        const obsVal = origTextarea ? origTextarea.value.trim() : '';

        if (!obsVal) {
            obsRow.remove();
            return;
        }

        const clonedTextarea = obsRow.querySelector('.block-observations-input');
        const textDiv = document.createElement('span');
        textDiv.style.cssText = 'white-space: pre-wrap; color: #334155; font-size: 12.5px; line-height: 1.45;';
        textDiv.innerText = obsVal;
        if (clonedTextarea && clonedTextarea.parentNode) {
            clonedTextarea.parentNode.replaceChild(textDiv, clonedTextarea);
        }
        obsRow.style.cssText = 'margin-top: 8px; padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; font-size: 12px; color: #475569; display: flex; gap: 6px; align-items: flex-start;';
    });

    // 2. Convertir inputs restantes en spans para el PDF (limpiando interruptores)
    const inputs = clone.querySelectorAll('input');
    inputs.forEach(input => {
        if (input.type === 'checkbox') {
            const switchLabel = input.closest('.re-switch');
            if (switchLabel && !input.checked) {
                switchLabel.remove();
            } else {
                const slider = switchLabel ? switchLabel.querySelector('.re-switch-slider') : null;
                if (slider) slider.remove();
                input.remove();
            }
            return;
        }
        const span = document.createElement('span');
        span.innerText = input.value;
        
        if (input.classList.contains('time-input')) {
            span.style.marginRight = "5px";
            span.style.fontSize = "12px";
            span.style.color = "#475569";
            span.style.fontFamily = "monospace";
        } else {
            span.style.fontWeight = "bold";
        }
        
        input.parentNode.replaceChild(span, input);
    });

    // 3. Mejorar aspecto de los bloques para impresión conservando el borde lateral de color y fondo suave
    const blocks = clone.querySelectorAll('.escaleta-block');
    blocks.forEach(block => {
        let railColor = '#06b6d4';
        let tintBg = 'rgba(6, 182, 212, 0.08)';
        let borderColor = 'rgba(6, 182, 212, 0.28)';

        if (block.classList.contains('response')) {
            railColor = '#f59e0b';
            tintBg = 'rgba(245, 158, 11, 0.09)';
            borderColor = 'rgba(245, 158, 11, 0.30)';
        } else if (block.classList.contains('audio-sintonia')) {
            railColor = '#f43f5e';
            tintBg = 'rgba(244, 63, 94, 0.08)';
            borderColor = 'rgba(244, 63, 94, 0.28)';
        } else if (block.classList.contains('audio-musica')) {
            railColor = '#10b981';
            tintBg = 'rgba(16, 185, 129, 0.08)';
            borderColor = 'rgba(16, 185, 129, 0.28)';
        } else if (block.classList.contains('audio-efectos')) {
            railColor = '#f59e0b';
            tintBg = 'rgba(245, 158, 11, 0.08)';
            borderColor = 'rgba(245, 158, 11, 0.28)';
        } else if (block.classList.contains('audio')) {
            railColor = '#f43f5e';
            tintBg = 'rgba(244, 63, 94, 0.08)';
            borderColor = 'rgba(244, 63, 94, 0.28)';
        }

        block.style.boxShadow = 'none';
        block.style.border = `1px solid ${borderColor}`;
        block.style.borderLeft = `5px solid ${railColor}`;
        block.style.backgroundColor = tintBg;

        const authorStrip = block.querySelector('.block-author-strip');
        if (authorStrip) {
            authorStrip.style.cssText = 'flex: 0 0 100%; order: -1; margin-bottom: 4px;';
        }
        block.style.marginBottom = '14px';
        block.style.borderRadius = '8px';
        block.style.padding = '12px 16px';
        block.style.pageBreakInside = 'avoid';
    });

    // 4. Formatear los textos largos (guiones) para que se vean enteros y elegantes
    const textPreviews = clone.querySelectorAll('.text-preview');
    textPreviews.forEach(div => {
        div.style.whiteSpace = 'pre-wrap';
        div.style.overflow = 'visible';
        div.style.textOverflow = 'clip';
        div.style.background = '#fafafa';
        div.style.border = '1px solid #e2e8f0';
        div.style.borderLeft = '4px solid #0284c7';
        div.style.padding = '10px 14px';
        div.style.fontStyle = 'normal';
        div.style.fontSize = '14px';
        div.style.lineHeight = '1.6';
        div.style.color = '#1e293b';
        div.style.marginTop = '6px';
        div.style.borderRadius = '4px';
    });

    // 5. Eliminar botones de acción (TTS, pre-escucha, borrar)
    const actions = clone.querySelectorAll('.block-actions');
    actions.forEach(a => a.remove());
    
    // 6. Añadir Diagrama de Gantt si existe
    const gantt = document.getElementById('ganttContainer');
    if (gantt && gantt.querySelector('.gantt-canvas')) {
        const ganttClone = gantt.cloneNode(true);
        ganttClone.style.display = 'block';
        ganttClone.style.marginTop = '30px';
        ganttClone.style.pageBreakBefore = 'always';
        
        const ganttTitle = document.createElement('h3');
        ganttTitle.innerText = "Diagrama de Gantt — Línea de Tiempo del Programa";
        ganttTitle.style.textAlign = "center";
        ganttTitle.style.color = "#0f172a";
        ganttTitle.style.marginBottom = "15px";
        ganttClone.insertBefore(ganttTitle, ganttClone.firstChild);
        
        clone.appendChild(ganttClone);
    }

    const opt = {
        margin:       [10, 10, 10, 10],
        filename:     filename,
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    if (typeof html2pdf !== 'undefined') {
        html2pdf().set(opt).from(clone).save();
    } else {
        console.error("Librería html2pdf no cargada");
    }
}
