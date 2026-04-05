// --- 1. SETUP ---
const canvas = document.getElementById('memeCanvas');
const ctx = canvas.getContext('2d');

const imageInput = document.getElementById('imageInput');
const textEditor = document.getElementById('textEditor');
const addTextBtn = document.getElementById('addTextBtn');
const addTopTextBtn = document.getElementById('addTopTextBtn');
const addBottomTextBtn = document.getElementById('addBottomTextBtn');
const deleteBtn = document.getElementById('deleteBtn');
const resetBtn = document.getElementById('resetBtn');
const downloadBtn = document.getElementById('downloadBtn');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');

const templateSelect = document.getElementById('templateSelect');
const applyTemplateBtn = document.getElementById('applyTemplateBtn');

const fontSelect = document.getElementById('fontSelect');
const fontSizeRange = document.getElementById('fontSizeRange');
const strokeWidthRange = document.getElementById('strokeWidthRange');
const textAlignSelect = document.getElementById('textAlignSelect');
const textColor = document.getElementById('textColor');
const outlineColor = document.getElementById('outlineColor');
const filterSelect = document.getElementById('filterSelect');
const circleToggle = document.getElementById('circleToggle');

const uppercaseBtn = document.getElementById('uppercaseBtn');
const lowercaseBtn = document.getElementById('lowercaseBtn');
const normalBtn = document.getElementById('normalBtn');

const statusText = document.getElementById('statusText');
const emptyState = document.getElementById('emptyState');
const toast = document.getElementById('toast');
const navButtons = document.querySelectorAll('.nav-btn');
const sections = document.querySelectorAll('.control-section');
const canvasCard = document.querySelector('.canvas-card');

const initialCanvasWidth = 900;
const initialCanvasHeight = 600;
canvas.width = initialCanvasWidth;
canvas.height = initialCanvasHeight;

let imageObject = null;
let imageSrc = '';
let texts = [];
let selectedText = null;
let activePointerId = null;
let movedDuringDrag = false;
let textCaseMode = 'uppercase';

let historyStack = [];
let redoStack = [];
let lastHistorySerialized = '';
let isApplyingHistory = false;

// --- 2. HELPERS ---
function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.hideTimer);
    showToast.hideTimer = setTimeout(() => toast.classList.remove('show'), 1500);
}

function updateStatus() {
    if (!imageObject) {
        statusText.textContent = 'Upload, drop, or select a template to start.';
        emptyState.style.display = 'block';
        return;
    }

    emptyState.style.display = 'none';

    if (!selectedText) {
        statusText.textContent = 'Tip: Long captions auto-wrap. Drag text to reposition.';
        return;
    }

    statusText.textContent = `Editing: "${selectedText.text || 'TEXT'}"`;
}

function applyCase(value) {
    if (textCaseMode === 'uppercase') return value.toUpperCase();
    if (textCaseMode === 'lowercase') return value.toLowerCase();
    return value;
}

function updateCaseButtons() {
    [uppercaseBtn, lowercaseBtn, normalBtn].forEach((btn) => btn.classList.remove('active'));
    if (textCaseMode === 'uppercase') uppercaseBtn.classList.add('active');
    else if (textCaseMode === 'lowercase') lowercaseBtn.classList.add('active');
    else normalBtn.classList.add('active');
}

function updateHistoryButtons() {
    undoBtn.disabled = historyStack.length <= 1;
    redoBtn.disabled = redoStack.length === 0;
}

function getCanvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
    };
}

function cloneTexts(source) {
    return source.map((t) => ({ ...t }));
}

function ensureTextDefaults(textObj) {
    return {
        text: textObj.text || 'TEXT',
        x: Number(textObj.x ?? canvas.width / 2),
        y: Number(textObj.y ?? canvas.height / 2),
        fontFamily: textObj.fontFamily || fontSelect.value,
        fontSize: Number(textObj.fontSize ?? fontSizeRange.value),
        strokeWidth: Number(textObj.strokeWidth ?? strokeWidthRange.value),
        fill: textObj.fill || textColor.value,
        stroke: textObj.stroke || outlineColor.value,
        align: textObj.align || textAlignSelect.value,
        maxWidthPercent: Number(textObj.maxWidthPercent ?? 0.9),
        isDragging: false
    };
}

function wrapParagraph(paragraph, maxWidth, font) {
    ctx.font = font;
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];

    const lines = [];
    let current = '';

    words.forEach((word) => {
        const candidate = current ? `${current} ${word}` : word;

        if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
            return;
        }

        if (current) {
            lines.push(current);
            current = '';
        }

        if (ctx.measureText(word).width <= maxWidth) {
            current = word;
            return;
        }

        let chunk = '';
        for (const char of word) {
            const next = `${chunk}${char}`;
            if (ctx.measureText(next).width <= maxWidth || chunk.length === 0) {
                chunk = next;
            } else {
                lines.push(chunk);
                chunk = char;
            }
        }
        current = chunk;
    });

    if (current) lines.push(current);
    return lines;
}

function getTextMetrics(textObj) {
    const font = `bold ${textObj.fontSize}px ${textObj.fontFamily}`;
    const maxWidth = Math.max(80, textObj.maxWidthPercent * canvas.width);
    const rawText = applyCase(textObj.text || 'TEXT');
    const paragraphs = rawText.split('\n');
    const lines = [];

    paragraphs.forEach((paragraph, index) => {
        lines.push(...wrapParagraph(paragraph, maxWidth, font));
        if (index < paragraphs.length - 1) lines.push('');
    });

    const finalLines = lines.length ? lines : [''];
    ctx.font = font;
    const widths = finalLines.map((line) => ctx.measureText(line).width);
    const widest = Math.max(...widths, 0);
    const lineHeight = textObj.fontSize * 1.15;
    const blockHeight = Math.max(lineHeight, finalLines.length * lineHeight);
    const topLineY = textObj.y - blockHeight / 2 + lineHeight / 2;

    let leftX = textObj.x - widest / 2;
    if (textObj.align === 'left') leftX = textObj.x;
    if (textObj.align === 'right') leftX = textObj.x - widest;

    return {
        lines: finalLines,
        widest,
        lineHeight,
        blockHeight,
        topLineY,
        leftX
    };
}

function selectText(textObj) {
    selectedText = textObj;

    if (!selectedText) {
        textEditor.value = '';
        updateStatus();
        drawMeme();
        return;
    }

    textEditor.value = selectedText.text;
    fontSelect.value = selectedText.fontFamily;
    textColor.value = selectedText.fill;
    outlineColor.value = selectedText.stroke;
    fontSizeRange.value = selectedText.fontSize;
    strokeWidthRange.value = selectedText.strokeWidth;
    textAlignSelect.value = selectedText.align;

    updateStatus();
    drawMeme();
}

function createSnapshot() {
    return {
        imageSrc,
        texts: cloneTexts(texts),
        selectedIndex: selectedText ? texts.indexOf(selectedText) : -1,
        filter: filterSelect.value,
        circle: circleToggle.checked,
        textCaseMode
    };
}

function pushHistory(force = false) {
    if (isApplyingHistory) return;

    const snapshot = createSnapshot();
    const serialized = JSON.stringify(snapshot);
    if (!force && serialized === lastHistorySerialized) return;

    historyStack.push(snapshot);
    if (historyStack.length > 120) historyStack.shift();
    redoStack = [];
    lastHistorySerialized = serialized;
    updateHistoryButtons();
}

function scheduleHistoryPush() {
    clearTimeout(scheduleHistoryPush.timer);
    scheduleHistoryPush.timer = setTimeout(() => pushHistory(), 280);
}

function loadImageFromSrc(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image failed to load.'));
        img.src = src;
    });
}

async function setImageFromDataUrl(dataUrl, options = {}) {
    const {
        clearTexts = true,
        toastMessage = 'Image loaded.',
        recordHistory = true
    } = options;

    try {
        const img = await loadImageFromSrc(dataUrl);
        imageObject = img;
        imageSrc = dataUrl;
        canvas.width = img.width;
        canvas.height = img.height;

        if (clearTexts) {
            texts = [];
            selectedText = null;
            textEditor.value = '';
        }

        drawMeme();
        updateStatus();
        if (toastMessage) showToast(toastMessage);
        if (recordHistory) pushHistory();
    } catch {
        showToast('Could not load that image.');
    }
}

function createText(content, yPosition) {
    if (!imageObject) {
        showToast('Upload an image first.');
        return;
    }

    const newText = ensureTextDefaults({
        text: content,
        x: canvas.width / 2,
        y: yPosition,
        fontFamily: fontSelect.value,
        fontSize: Number(fontSizeRange.value),
        strokeWidth: Number(strokeWidthRange.value),
        fill: textColor.value,
        stroke: outlineColor.value,
        align: textAlignSelect.value,
        maxWidthPercent: 0.9
    });

    texts.push(newText);
    selectText(newText);
    pushHistory();
}

function deleteSelectedText() {
    if (!selectedText) {
        showToast('No text selected.');
        return;
    }

    texts = texts.filter((t) => t !== selectedText);
    selectedText = null;
    textEditor.value = '';
    drawMeme();
    updateStatus();
    showToast('Text removed.');
    pushHistory();
}

function resetCanvas() {
    imageObject = null;
    imageSrc = '';
    texts = [];
    selectedText = null;
    imageInput.value = '';
    textEditor.value = '';
    filterSelect.value = 'none';
    circleToggle.checked = false;
    templateSelect.value = '';
    textCaseMode = 'uppercase';
    updateCaseButtons();
    canvas.width = initialCanvasWidth;
    canvas.height = initialCanvasHeight;
    drawMeme();
    updateStatus();
    showToast('Canvas reset.');
    pushHistory();
}

function generateTemplateData(type) {
    const tpl = document.createElement('canvas');
    tpl.width = 1080;
    tpl.height = 1080;
    const tctx = tpl.getContext('2d');

    if (type === 'sunset') {
        const g = tctx.createLinearGradient(0, 0, 0, tpl.height);
        g.addColorStop(0, '#ff7b54');
        g.addColorStop(0.45, '#ff4f81');
        g.addColorStop(1, '#2e1a47');
        tctx.fillStyle = g;
        tctx.fillRect(0, 0, tpl.width, tpl.height);

        tctx.fillStyle = 'rgba(255,255,255,0.15)';
        tctx.beginPath();
        tctx.arc(tpl.width * 0.72, tpl.height * 0.26, 130, 0, Math.PI * 2);
        tctx.fill();
    } else if (type === 'neon') {
        tctx.fillStyle = '#0f1026';
        tctx.fillRect(0, 0, tpl.width, tpl.height);

        const circles = [
            ['#00e5ff', 0.2, 0.28, 180],
            ['#ff3cf0', 0.74, 0.22, 210],
            ['#8cff00', 0.6, 0.72, 240]
        ];
        circles.forEach(([color, x, y, r]) => {
            const g = tctx.createRadialGradient(tpl.width * x, tpl.height * y, 10, tpl.width * x, tpl.height * y, r);
            g.addColorStop(0, color);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            tctx.fillStyle = g;
            tctx.fillRect(0, 0, tpl.width, tpl.height);
        });
    } else if (type === 'comic') {
        tctx.fillStyle = '#ffd400';
        tctx.fillRect(0, 0, tpl.width, tpl.height);
        tctx.strokeStyle = '#121212';
        tctx.lineWidth = 6;

        for (let i = 0; i < 22; i += 1) {
            tctx.beginPath();
            tctx.moveTo(tpl.width / 2, tpl.height / 2);
            const angle = (Math.PI * 2 * i) / 22;
            const x = tpl.width / 2 + Math.cos(angle) * tpl.width;
            const y = tpl.height / 2 + Math.sin(angle) * tpl.height;
            tctx.lineTo(x, y);
            tctx.stroke();
        }
    } else {
        const g = tctx.createLinearGradient(0, 0, tpl.width, tpl.height);
        g.addColorStop(0, '#101426');
        g.addColorStop(1, '#232b44');
        tctx.fillStyle = g;
        tctx.fillRect(0, 0, tpl.width, tpl.height);

        tctx.fillStyle = 'rgba(255,255,255,0.05)';
        tctx.fillRect(100, 120, 880, 840);
    }

    return tpl.toDataURL('image/png');
}

function handleImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
        showToast('Please drop an image file.');
        return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
        setImageFromDataUrl(event.target.result, {
            clearTexts: true,
            toastMessage: 'Image loaded.',
            recordHistory: true
        });
    };
    reader.readAsDataURL(file);
}

// --- 3. DRAWING ENGINE ---
function drawMeme() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!imageObject) {
        canvas.classList.remove('dragging');
        return;
    }

    ctx.filter = filterSelect.value;

    if (circleToggle.checked) {
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        const radius = Math.min(canvas.width, canvas.height) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(imageObject, 0, 0, canvas.width, canvas.height);
        ctx.restore();
    } else {
        ctx.drawImage(imageObject, 0, 0, canvas.width, canvas.height);
    }

    ctx.filter = 'none';

    texts.forEach((t) => {
        const normalizedText = ensureTextDefaults(t);
        Object.assign(t, normalizedText);

        const metrics = getTextMetrics(t);

        ctx.font = `bold ${t.fontSize}px ${t.fontFamily}`;
        ctx.fillStyle = t.fill;
        ctx.strokeStyle = t.stroke;
        ctx.lineWidth = t.strokeWidth;
        ctx.textAlign = t.align;
        ctx.textBaseline = 'middle';

        metrics.lines.forEach((line, index) => {
            const lineY = metrics.topLineY + metrics.lineHeight * index;
            ctx.strokeText(line, t.x, lineY);
            ctx.fillText(line, t.x, lineY);
        });

        if (t === selectedText) {
            const paddingX = 16;
            const paddingY = 14;
            const top = metrics.topLineY - metrics.lineHeight / 2;

            ctx.save();
            ctx.strokeStyle = '#35d0ff';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 5]);
            ctx.strokeRect(
                metrics.leftX - paddingX,
                top - paddingY,
                metrics.widest + paddingX * 2,
                metrics.blockHeight + paddingY * 2
            );
            ctx.restore();
        }
    });
}

// --- 4. HISTORY ---
async function applySnapshot(snapshot) {
    isApplyingHistory = true;

    textCaseMode = snapshot.textCaseMode || 'uppercase';
    filterSelect.value = snapshot.filter || 'none';
    circleToggle.checked = !!snapshot.circle;
    updateCaseButtons();

    texts = cloneTexts(snapshot.texts || []).map(ensureTextDefaults);

    if (snapshot.imageSrc) {
        try {
            const img = await loadImageFromSrc(snapshot.imageSrc);
            imageObject = img;
            imageSrc = snapshot.imageSrc;
            canvas.width = img.width;
            canvas.height = img.height;
        } catch {
            imageObject = null;
            imageSrc = '';
            canvas.width = initialCanvasWidth;
            canvas.height = initialCanvasHeight;
        }
    } else {
        imageObject = null;
        imageSrc = '';
        canvas.width = initialCanvasWidth;
        canvas.height = initialCanvasHeight;
    }

    const idx = Number(snapshot.selectedIndex ?? -1);
    selectedText = idx >= 0 && idx < texts.length ? texts[idx] : null;

    if (selectedText) {
        textEditor.value = selectedText.text;
        fontSelect.value = selectedText.fontFamily;
        fontSizeRange.value = selectedText.fontSize;
        strokeWidthRange.value = selectedText.strokeWidth;
        textAlignSelect.value = selectedText.align;
        textColor.value = selectedText.fill;
        outlineColor.value = selectedText.stroke;
    } else {
        textEditor.value = '';
    }

    drawMeme();
    updateStatus();
    isApplyingHistory = false;
}

async function undo() {
    if (historyStack.length <= 1) {
        showToast('Nothing to undo.');
        return;
    }

    const current = historyStack.pop();
    redoStack.push(current);
    const previous = historyStack[historyStack.length - 1];
    await applySnapshot(previous);
    lastHistorySerialized = JSON.stringify(previous);
    updateHistoryButtons();
    showToast('Undone.');
}

async function redo() {
    if (redoStack.length === 0) {
        showToast('Nothing to redo.');
        return;
    }

    const next = redoStack.pop();
    historyStack.push(next);
    await applySnapshot(next);
    lastHistorySerialized = JSON.stringify(next);
    updateHistoryButtons();
    showToast('Redone.');
}

// --- 5. IMAGE LOAD + DRAG AND DROP ---
imageInput.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    handleImageFile(file);
});

['dragover', 'drop'].forEach((eventName) => {
    window.addEventListener(eventName, (event) => {
        event.preventDefault();
    });
});

canvasCard.addEventListener('dragenter', (event) => {
    event.preventDefault();
    canvasCard.classList.add('drag-over');
});

canvasCard.addEventListener('dragover', (event) => {
    event.preventDefault();
    canvasCard.classList.add('drag-over');
});

canvasCard.addEventListener('dragleave', (event) => {
    if (!canvasCard.contains(event.relatedTarget)) {
        canvasCard.classList.remove('drag-over');
    }
});

canvasCard.addEventListener('drop', (event) => {
    event.preventDefault();
    canvasCard.classList.remove('drag-over');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    handleImageFile(file);
});

applyTemplateBtn.addEventListener('click', () => {
    const value = templateSelect.value;
    if (!value) {
        showToast('Pick a template first.');
        return;
    }

    const dataUrl = generateTemplateData(value);
    setImageFromDataUrl(dataUrl, {
        clearTexts: true,
        toastMessage: 'Template applied.',
        recordHistory: true
    });
});

// --- 6. TEXT ACTIONS ---
addTextBtn.addEventListener('click', () => {
    createText('NEW TEXT', canvas.height / 2);
    showToast('Text added.');
});

addTopTextBtn.addEventListener('click', () => {
    createText('TOP TEXT', Math.max(60, Number(fontSizeRange.value)));
    showToast('Top text added.');
});

addBottomTextBtn.addEventListener('click', () => {
    createText('BOTTOM TEXT', canvas.height - Math.max(60, Number(fontSizeRange.value)));
    showToast('Bottom text added.');
});

textEditor.addEventListener('input', () => {
    if (!selectedText) return;
    selectedText.text = textEditor.value;
    drawMeme();
    updateStatus();
    scheduleHistoryPush();
});

deleteBtn.addEventListener('click', deleteSelectedText);
resetBtn.addEventListener('click', resetCanvas);

// --- 7. STYLE CONTROLS ---
fontSelect.addEventListener('change', () => {
    if (!selectedText) return;
    selectedText.fontFamily = fontSelect.value;
    drawMeme();
    pushHistory();
});

fontSizeRange.addEventListener('input', () => {
    if (!selectedText) return;
    selectedText.fontSize = Number(fontSizeRange.value);
    drawMeme();
    scheduleHistoryPush();
});

strokeWidthRange.addEventListener('input', () => {
    if (!selectedText) return;
    selectedText.strokeWidth = Number(strokeWidthRange.value);
    drawMeme();
    scheduleHistoryPush();
});

textAlignSelect.addEventListener('change', () => {
    if (!selectedText) return;
    selectedText.align = textAlignSelect.value;
    drawMeme();
    pushHistory();
});

textColor.addEventListener('input', () => {
    if (!selectedText) return;
    selectedText.fill = textColor.value;
    drawMeme();
    scheduleHistoryPush();
});

outlineColor.addEventListener('input', () => {
    if (!selectedText) return;
    selectedText.stroke = outlineColor.value;
    drawMeme();
    scheduleHistoryPush();
});

filterSelect.addEventListener('change', () => {
    drawMeme();
    pushHistory();
});

circleToggle.addEventListener('change', () => {
    drawMeme();
    pushHistory();
});

uppercaseBtn.addEventListener('click', () => {
    textCaseMode = 'uppercase';
    updateCaseButtons();
    drawMeme();
    pushHistory();
});

lowercaseBtn.addEventListener('click', () => {
    textCaseMode = 'lowercase';
    updateCaseButtons();
    drawMeme();
    pushHistory();
});

normalBtn.addEventListener('click', () => {
    textCaseMode = 'normal';
    updateCaseButtons();
    drawMeme();
    pushHistory();
});

// --- 8. CANVAS INTERACTION (POINTER EVENTS) ---
canvas.addEventListener('pointerdown', (event) => {
    if (!imageObject) return;

    movedDuringDrag = false;
    const point = getCanvasPoint(event.clientX, event.clientY);
    activePointerId = event.pointerId;

    let hit = null;
    for (let i = texts.length - 1; i >= 0; i -= 1) {
        const t = texts[i];
        const metrics = getTextMetrics(t);
        const top = metrics.topLineY - metrics.lineHeight / 2;

        const isInsideX = point.x >= metrics.leftX - 16 && point.x <= metrics.leftX + metrics.widest + 16;
        const isInsideY = point.y >= top - 14 && point.y <= top + metrics.blockHeight + 14;

        if (isInsideX && isInsideY) {
            hit = t;
            break;
        }
    }

    texts.forEach((t) => {
        t.isDragging = false;
    });

    if (hit) {
        hit.isDragging = true;
        selectText(hit);
        canvas.classList.add('dragging');
        canvas.setPointerCapture(event.pointerId);
    } else {
        selectText(null);
    }
});

canvas.addEventListener('pointermove', (event) => {
    if (!selectedText || !selectedText.isDragging || event.pointerId !== activePointerId) return;
    const point = getCanvasPoint(event.clientX, event.clientY);
    selectedText.x = point.x;
    selectedText.y = point.y;
    movedDuringDrag = true;
    drawMeme();
});

function stopDragging(event) {
    if (event && event.pointerId !== activePointerId) return;
    if (selectedText) selectedText.isDragging = false;
    activePointerId = null;
    canvas.classList.remove('dragging');

    if (movedDuringDrag) {
        pushHistory();
        movedDuringDrag = false;
    }
}

canvas.addEventListener('pointerup', stopDragging);
canvas.addEventListener('pointercancel', stopDragging);

// --- 9. NAVIGATION + SHORTCUTS ---
navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        navButtons.forEach((n) => n.classList.remove('active'));
        sections.forEach((section) => section.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(targetId)?.classList.add('active');
    });
});

function downloadMeme() {
    if (!imageObject) {
        showToast('Nothing to download yet.');
        return;
    }
    const link = document.createElement('a');
    link.download = 'meme.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Download started.');
}

downloadBtn.addEventListener('click', downloadMeme);
undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

window.addEventListener('keydown', async (event) => {
    const isMeta = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if ((event.key === 'Delete' || event.key === 'Backspace') && document.activeElement !== textEditor) {
        deleteSelectedText();
    }

    if (isMeta && key === 's') {
        event.preventDefault();
        downloadMeme();
    }

    if (isMeta && key === 'n') {
        event.preventDefault();
        createText('NEW TEXT', canvas.height / 2);
        showToast('Text added.');
    }

    if (isMeta && key === 'z' && !event.shiftKey) {
        event.preventDefault();
        await undo();
    }

    if ((isMeta && key === 'y') || (isMeta && key === 'z' && event.shiftKey)) {
        event.preventDefault();
        await redo();
    }
});

// --- 10. INITIALIZE ---
updateCaseButtons();
drawMeme();
updateStatus();
pushHistory(true);
updateHistoryButtons();