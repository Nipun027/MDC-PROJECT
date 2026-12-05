/* =========================================================
   DOCUFIND AI — APP.JS
   Works with the index.html shared in this conversation.
   ========================================================= */

(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);

    const els = {
        searchForm: $("searchForm"),
        searchInput: $("searchInput"),
        contentSearch: $("contentSearch"),
        fuzzySearch: $("fuzzySearch"),
        fileInput: $("fileInput"),
        folderInput: $("folderInput"),
        uploadStatus: $("uploadStatus"),
        clearLibraryButton: $("clearLibraryButton"),
        documentCount: $("documentCount"),
        resultCount: $("resultCount"),
        libraryList: $("libraryList"),
        resultsList: $("resultsList"),
        searchMessage: $("searchMessage"),

        studyDocument: $("studyDocument"),
        summarizeButton: $("summarizeButton"),
        topicsButton: $("topicsButton"),
        testButton: $("testButton"),
        customTopic: $("customTopic"),
        saveTopicButton: $("saveTopicButton"),
        studyStatus: $("studyStatus"),
        studyOutput: $("studyOutput")
    };

    const DB_NAME = "DocuFindAI_Database";
    const STORE_NAME = "documents";
    let db = null;
    let documents = [];
    let searchResults = [];

    /* -------------------- General helpers -------------------- */

    function setStatus(element, message, isError = false) {
        if (!element) return;
        element.textContent = message;
        element.style.color = isError ? "#b91c1c" : "";
    }

    function escapeHTML(value = "") {
        return String(value).replace(/[&<>"']/g, (character) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]);
    }

    function makeId() {
        return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    function getExtension(name = "") {
        return name.split(".").pop().toLowerCase();
    }

    function normalizeText(text = "") {
        return String(text).toLowerCase().replace(/\s+/g, " ").trim();
    }

    function getDocumentById(id) {
        return documents.find((doc) => String(doc.id) === String(id));
    }

    /* -------------------- IndexedDB -------------------- */

    function openDatabase() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error("This browser does not support IndexedDB."));
                return;
            }

            const request = indexedDB.open(DB_NAME, 1);

            request.onupgradeneeded = () => {
                const database = request.result;

                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    database.createObjectStore(STORE_NAME, { keyPath: "id" });
                }
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    function getAllDocuments() {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, "readonly");
            const request = transaction.objectStore(STORE_NAME).getAll();

            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    function saveDocument(documentData) {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).put(documentData);

            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }

    function deleteAllDocuments() {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).clear();

            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }

    /* -------------------- File text extraction -------------------- */

    async function extractPDF(file) {
        if (!window.pdfjsLib) {
            throw new Error("PDF support did not load. Check your internet connection and refresh.");
        }

        const data = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data }).promise;
        const pages = [];

        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();
            const pageText = content.items.map((item) => item.str || "").join(" ");
            pages.push(pageText);
        }

        return pages.join("\n\n");
    }

    async function extractDOCX(file) {
        if (!window.mammoth) {
            throw new Error("DOCX support did not load. Check your internet connection and refresh.");
        }

        const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        return result.value || "";
    }

    async function extractText(file) {
        const extension = getExtension(file.name);

        if (extension === "pdf") return extractPDF(file);
        if (extension === "docx") return extractDOCX(file);

        return file.text();
    }

    /* -------------------- Library rendering -------------------- */

    function renderLibrary() {
        if (!els.libraryList) return;

        els.documentCount.textContent = String(documents.length);

        if (documents.length === 0) {
            els.libraryList.innerHTML = `
                <div class="empty-state">
                    <h4>Your library is empty</h4>
                    <p>Select documents above to start building your library.</p>
                </div>`;
            refreshStudyDocumentOptions();
            return;
        }

        els.libraryList.innerHTML = documents.map((doc) => {
            const isPDF = getExtension(doc.name) === "pdf";

            return `
                <article class="library-item">
                    <div class="library-item-info">
                        <h4>${escapeHTML(doc.name)}</h4>
                        <p>${escapeHTML(doc.path || doc.name)}</p>
                        <p>${(doc.text || "").length.toLocaleString()} characters indexed</p>
                    </div>
                    <div class="library-item-actions">
                        ${isPDF && doc.file
                            ? `<button type="button" class="button button-secondary" data-open-pdf="${escapeHTML(doc.id)}">Open PDF</button>`
                            : ""}
                        <button type="button" class="button button-secondary" data-study-doc="${escapeHTML(doc.id)}">Study this</button>
                    </div>
                </article>`;
        }).join("");

        refreshStudyDocumentOptions();
    }

    function refreshStudyDocumentOptions() {
        if (!els.studyDocument) return;

        const previousValue = els.studyDocument.value;

        els.studyDocument.innerHTML = `
            <option value="">Choose an indexed document</option>
            ${documents.map((doc) => `
                <option value="${escapeHTML(doc.id)}">${escapeHTML(doc.name)}</option>
            `).join("")}`;

        if (documents.some((doc) => String(doc.id) === previousValue)) {
            els.studyDocument.value = previousValue;
        }
    }

    /* -------------------- Upload handling -------------------- */

    async function handleFiles(fileList) {
        const files = Array.from(fileList || []);

        if (!files.length) return;

        let added = 0;
        let skipped = 0;
        let failed = 0;

        setStatus(els.uploadStatus, `Processing ${files.length} file(s)...`);

        for (const file of files) {
            const extension = getExtension(file.name);
            const supported = [
                "pdf", "docx", "txt", "md", "csv",
                "json", "html", "htm", "log"
            ];

            if (!supported.includes(extension)) {
                skipped++;
                continue;
            }

            try {
                const path = file.webkitRelativePath || file.name;
                const existing = documents.find((doc) => doc.path === path && doc.name === file.name);

                if (existing) {
                    skipped++;
                    continue;
                }

                const text = await extractText(file);

                const documentData = {
                    id: makeId(),
                    name: file.name,
                    path,
                    type: file.type || extension,
                    size: file.size,
                    text: text || "",
                    file: extension === "pdf" ? file : null,
                    notes: "",
                    addedAt: new Date().toISOString()
                };

                await saveDocument(documentData);
                documents.push(documentData);
                added++;
            } catch (error) {
                console.error("File processing error:", file.name, error);
                failed++;
            }
        }

        renderLibrary();

        let message = `Finished. Added ${added} file(s).`;
        if (skipped) message += ` Skipped ${skipped}.`;
        if (failed) message += ` Failed ${failed}. Check the browser Console for details.`;

        setStatus(els.uploadStatus, message, failed > 0);
    }

    /* -------------------- PDF opening -------------------- */

    function openPDF(documentId) {
        const doc = getDocumentById(documentId);

        if (!doc || !doc.file) {
            setStatus(
                els.uploadStatus,
                "The original PDF file is not stored in this browser. Upload that PDF again to open it.",
                true
            );
            return;
        }

        const url = URL.createObjectURL(doc.file);
        const newWindow = window.open(url, "_blank");

        if (!newWindow) {
            const link = document.createElement("a");
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener";
            link.click();
        }

        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    /* -------------------- Search -------------------- */

    function scoreDocument(doc, query) {
        const normalizedQuery = normalizeText(query);
        if (!normalizedQuery) return 0;

        const title = normalizeText(doc.name);
        const content = normalizeText(doc.text);
        const words = normalizedQuery.split(" ").filter(Boolean);

        let score = 0;

        if (title.includes(normalizedQuery)) score += 10;
        if (content.includes(normalizedQuery)) score += 6;

        for (const word of words) {
            if (title.includes(word)) score += 3;
            if (content.includes(word)) score += 1;
        }

        if (els.fuzzySearch?.checked && score === 0) {
            const firstWord = words[0] || "";
            if (firstWord.length > 4 && content.includes(firstWord.slice(0, -1))) {
                score += 1;
            }
        }

        return score;
    }

    function renderSearchResults(results, query) {
        searchResults = results;
        els.resultCount.textContent = String(results.length);

        if (!results.length) {
            els.resultsList.innerHTML = `
                <div class="empty-state">
                    <p>No matching documents found for “${escapeHTML(query)}”.</p>
                </div>`;
            return;
        }

        els.resultsList.innerHTML = results.map(({ doc, score }) => {
            const text = doc.text || "";
            const index = normalizeText(text).indexOf(normalizeText(query));
            const snippet = index >= 0
                ? text.slice(Math.max(0, index - 120), index + 260)
                : text.slice(0, 300);

            const percent = Math.min(100, Math.round(score * 5));

            return `
                <article class="result-card">
                    <h4>${escapeHTML(doc.name)}</h4>
                    <p><strong>Source:</strong> ${escapeHTML(doc.path || doc.name)}</p>
                    <p><strong>Similarity estimate:</strong> ${percent}%</p>
                    <p>${escapeHTML(snippet || "No readable text was extracted from this document.")}</p>
                    <button type="button" class="button button-secondary" data-study-doc="${escapeHTML(doc.id)}">
                        Study this document
                    </button>
                </article>`;
        }).join("");
    }

    function performSearch(event) {
        if (event) event.preventDefault();

        const query = els.searchInput.value.trim();

        if (!query) {
            setStatus(els.searchMessage, "Enter a search term to get started.");
            els.resultsList.innerHTML = `
                <div class="empty-state"><p>Your search results will appear here.</p></div>`;
            els.resultCount.textContent = "0";
            return;
        }

        const results = documents
            .map((doc) => ({ doc, score: scoreDocument(doc, query) }))
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score);

        setStatus(els.searchMessage, `Search completed. Showing ${results.length} matching document(s).`);
        renderSearchResults(results, query);
    }

    /* -------------------- Study Assistant -------------------- */

    function getSelectedStudyDocument() {
        return getDocumentById(els.studyDocument.value);
    }

    function getStudyText(doc) {
        const notes = doc.notes ? `\n\nAdditional information:\n${doc.notes}` : "";
        return `${doc.text || ""}${notes}`.trim();
    }

    function getSentences(text) {
        return text
            .replace(/\s+/g, " ")
            .split(/(?<=[.!?])\s+/)
            .map((sentence) => sentence.trim())
            .filter((sentence) => sentence.length > 30);
    }

    function summarizeText(text) {
        const sentences = getSentences(text);

        if (!sentences.length) {
            return text.slice(0, 1200) || "No readable text is available in this document.";
        }

        const selected = sentences.slice(0, 8);
        return selected.map((sentence) => `• ${sentence}`).join("\n\n");
    }

    function findExamTopics(text) {
        const words = text.toLowerCase().match(/[a-z][a-z-]{3,}/g) || [];
        const stopWords = new Set([
            "this", "that", "with", "from", "have", "were", "been",
            "their", "there", "which", "when", "what", "where",
            "will", "would", "could", "should", "about", "into",
            "also", "than", "then", "these", "those", "such",
            "your", "they", "them", "each", "only", "more",
            "some", "very", "because", "while", "using", "used"
        ]);

        const frequency = new Map();

        for (const word of words) {
            if (stopWords.has(word)) continue;
            frequency.set(word, (frequency.get(word) || 0) + 1);
        }

        const topics = [...frequency.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([word, count]) => `${word} (mentioned ${count} times)`);

        return topics.length
            ? topics.map((topic, index) => `${index + 1}. ${topic}`).join("\n")
            : "No clear recurring topics were detected. Try a document with more readable text.";
    }

    function generatePracticeTest(text) {
        const sentences = getSentences(text);
        const questions = sentences.slice(0, 5);

        if (!questions.length) {
            return "There is not enough readable text to create practice questions.";
        }

        return questions.map((sentence, index) => {
            return `${index + 1}. Explain the following idea in your own words:\n“${sentence}”`;
        }).join("\n\n");
    }

    function showStudyOutput(title, content, doc) {
        const source = doc.path || doc.name;

        els.studyOutput.innerHTML = `
            <h4>${escapeHTML(title)}</h4>
            <p><strong>Source document:</strong> ${escapeHTML(source)}</p>
            <pre>${escapeHTML(content)}</pre>`;
    }

    function runStudyAction(action) {
        const doc = getSelectedStudyDocument();

        if (!doc) {
            setStatus(els.studyStatus, "Select a document from the library first.", true);
            return;
        }

        const text = getStudyText(doc);

        if (!text) {
            setStatus(els.studyStatus, "This document has no readable text to study.", true);
            return;
        }

        if (action === "summary") {
            showStudyOutput("Document Summary", summarizeText(text), doc);
        } else if (action === "topics") {
            showStudyOutput("Important / Recurring Topics", findExamTopics(text), doc);
        } else if (action === "test") {
            showStudyOutput("Practice Questions", generatePracticeTest(text), doc);
        }

        setStatus(els.studyStatus, `Study output created from ${doc.name}.`);
    }

    async function saveAdditionalInformation() {
        const doc = getSelectedStudyDocument();

        if (!doc) {
            setStatus(els.studyStatus, "Select a document before saving additional information.", true);
            return;
        }

        doc.notes = els.customTopic.value.trim();

        try {
            await saveDocument(doc);
            setStatus(els.studyStatus, `Additional information saved for ${doc.name}.`);
        } catch (error) {
            console.error(error);
            setStatus(els.studyStatus, "Could not save the additional information.", true);
        }
    }

    function selectDocumentForStudy(documentId) {
        const doc = getDocumentById(documentId);
        if (!doc) return;

        els.studyDocument.value = String(doc.id);
        els.customTopic.value = doc.notes || "";
        setStatus(els.studyStatus, `Selected ${doc.name}.`);
        els.studyOutput.innerHTML = "";
        els.studyDocument.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    /* -------------------- Event listeners -------------------- */

    function attachEvents() {
        els.fileInput?.addEventListener("change", async (event) => {
            await handleFiles(event.target.files);
            event.target.value = "";
        });

        els.folderInput?.addEventListener("change", async (event) => {
            await handleFiles(event.target.files);
            event.target.value = "";
        });

        els.searchForm?.addEventListener("submit", performSearch);

        els.clearLibraryButton?.addEventListener("click", async () => {
            const confirmed = window.confirm("Clear all documents from this browser's library?");
            if (!confirmed) return;

            try {
                await deleteAllDocuments();
                documents = [];
                renderLibrary();
                els.resultsList.innerHTML = `
                    <div class="empty-state"><p>Your search results will appear here.</p></div>`;
                els.resultCount.textContent = "0";
                setStatus(els.uploadStatus, "Library cleared.");
                setStatus(els.searchMessage, "Enter a search term to get started.");
                els.studyOutput.innerHTML = "";
                setStatus(els.studyStatus, "Select a document to begin.");
            } catch (error) {
                console.error(error);
                setStatus(els.uploadStatus, "Could not clear the library.", true);
            }
        });

        els.libraryList?.addEventListener("click", (event) => {
            const openButton = event.target.closest("[data-open-pdf]");
            const studyButton = event.target.closest("[data-study-doc]");

            if (openButton) openPDF(openButton.dataset.openPdf);
            if (studyButton) selectDocumentForStudy(studyButton.dataset.studyDoc);
        });

        els.resultsList?.addEventListener("click", (event) => {
            const button = event.target.closest("[data-study-doc]");
            if (button) selectDocumentForStudy(button.dataset.studyDoc);
        });

        els.studyDocument?.addEventListener("change", () => {
            const doc = getSelectedStudyDocument();
            els.customTopic.value = doc?.notes || "";
            els.studyOutput.innerHTML = "";
            setStatus(els.studyStatus, doc ? `Selected ${doc.name}.` : "Select a document to begin.");
        });

        els.summarizeButton?.addEventListener("click", () => runStudyAction("summary"));
        els.topicsButton?.addEventListener("click", () => runStudyAction("topics"));
        els.testButton?.addEventListener("click", () => runStudyAction("test"));
        els.saveTopicButton?.addEventListener("click", saveAdditionalInformation);
    }

    /* -------------------- Start app -------------------- */

    async function init() {
        attachEvents();

        try {
            db = await openDatabase();
            documents = await getAllDocuments();
            renderLibrary();
            setStatus(els.uploadStatus, `Library ready. ${documents.length} document(s) loaded.`);
        } catch (error) {
            console.error("DocuFind AI database error:", error);
            setStatus(
                els.uploadStatus,
                "Could not open the browser library. Try refreshing the page.",
                true
            );
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
