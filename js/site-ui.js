document.addEventListener('DOMContentLoaded', () => {
        // --- Gerenciador do Player de Rádio ---
        const catholicRadio = document.getElementById('catholicRadio');
        const radioPlayerButton = document.getElementById('radio-player-button');
        const radioStatus = document.getElementById('radio-status');
        const streamUrl = 'https://aparecida.jmvstream.com/stream';

        let isConnecting = false;
        let radioAttemptId = 0;

        const startRadio = () => {
            if (isConnecting) return;
            isConnecting = true;
            const attemptId = ++radioAttemptId;
            catholicRadio.src = streamUrl;
            catholicRadio.muted = false;
            radioPlayerButton.className = 'loading';
            radioPlayerButton.textContent = '▶';
            radioStatus.textContent = 'Carregando...';
            radioPlayerButton.setAttribute('aria-pressed', 'true');

            catholicRadio.load();
            const playPromise = catholicRadio.play();
            if (playPromise !== undefined) {
                playPromise.then(() => {
                    if (attemptId !== radioAttemptId) return;
                    isConnecting = false;
                    radioPlayerButton.className = 'playing';
                    radioPlayerButton.textContent = '❚❚';
                    radioStatus.textContent = 'Tocando Rádio Aparecida';
                    radioPlayerButton.setAttribute('aria-pressed', 'true');
                }).catch(err => {
                    if (attemptId !== radioAttemptId) return;
                    isConnecting = false;
                    console.warn('Bloqueio ou falha de reprodução:', err);
                    radioPlayerButton.className = '';
                    radioPlayerButton.textContent = '▶';
                    radioPlayerButton.setAttribute('aria-pressed', 'false');
                    radioStatus.textContent = err?.name === 'NotAllowedError'
                        ? 'Toque em reproduzir para iniciar a rádio.'
                        : 'Não foi possível iniciar a Rádio Aparecida. Confira sua conexão e tente novamente.';
                });
            }
        };

        const stopRadio = () => {
            ++radioAttemptId;
            isConnecting = false;
            catholicRadio.pause();
            catholicRadio.removeAttribute('src');
            catholicRadio.load();
            radioPlayerButton.className = '';
            radioPlayerButton.textContent = '▶';
            radioStatus.textContent = 'Rádio Católica';
            radioPlayerButton.setAttribute('aria-pressed', 'false');
        };

        radioPlayerButton.addEventListener('click', () => {
            // Se uma tentativa foi iniciada, o usuário pode pará-la mesmo que o
            // navegador já tenha marcado o áudio como pausado após uma falha.
            if (isConnecting || catholicRadio.hasAttribute('src')) {
                stopRadio();
            } else {
                startRadio();
            }
        });

        catholicRadio.addEventListener('waiting', () => {
            if (catholicRadio.hasAttribute('src') && !catholicRadio.paused) radioStatus.textContent = 'Conectando à Rádio Aparecida…';
        });

        catholicRadio.addEventListener('stalled', () => {
            if (catholicRadio.hasAttribute('src') && !catholicRadio.paused) radioStatus.textContent = 'O sinal da rádio está instável. Tente novamente em instantes.';
        });

        catholicRadio.addEventListener('playing', () => {
            if (!catholicRadio.hasAttribute('src')) return;
            isConnecting = false;
            radioPlayerButton.className = 'playing';
            radioPlayerButton.textContent = '❚❚';
            radioStatus.textContent = 'Tocando Rádio Aparecida';
            radioPlayerButton.setAttribute('aria-pressed', 'true');
        });

        catholicRadio.addEventListener('error', () => {
            if (!catholicRadio.hasAttribute('src')) return;
            isConnecting = false;
            radioPlayerButton.className = '';
            radioPlayerButton.textContent = '▶';
            radioStatus.textContent = 'A Rádio Aparecida está indisponível no momento. Confira sua conexão e tente novamente.';
            radioPlayerButton.setAttribute('aria-pressed', 'false');
        });

        // --- Gerenciador acessível de modais ---
        const modals = [...document.querySelectorAll('.modal[role="dialog"]')];
        let lastModalTrigger = null;
        let activeModal = null;

        const getModalFocusables = modal => [...modal.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )].filter(el => !el.hidden && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length);

        const closeActiveModal = () => {
            if (!activeModal) return;
            const closingModal = activeModal;
            closingModal.classList.remove('active');
            closingModal.setAttribute('aria-hidden', 'true');
            activeModal = null;
            document.body.classList.remove('modal-open');
            if (lastModalTrigger?.isConnected) lastModalTrigger.focus();
            lastModalTrigger = null;
        };

        const dailyLoads = new WeakMap();
        async function loadDailyReferences(modal) {
            const target = modal.querySelector('[data-daily-metadata]');
            if (!target) return;
            const previous = dailyLoads.get(modal);
            if (previous) previous.abort();
            const controller = new AbortController();
            dailyLoads.set(modal, controller);
            const timer = setTimeout(() => controller.abort(), 8000);
            target.textContent = 'Consultando as referências litúrgicas do dia…';
            try {
                const today = new Intl.DateTimeFormat('en-CA', { year:'numeric', month:'2-digit', day:'2-digit', timeZone:'America/Sao_Paulo' }).format(new Date());
                const endpoint = new URL('https://api-liturgia-diaria.vercel.app/cnbb');
                endpoint.searchParams.set('date', today);
                const response = await fetch(endpoint, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
                if (!response.ok) throw new Error('Fonte temporariamente indisponível');
                const data = await response.json();
                if (data.date !== today || data.source !== 'CNBB' || !Array.isArray(data.celebrations)) throw new Error('Data ou formato não confirmados');
                const celebration = data.celebrations[0];
                if (!celebration || !Array.isArray(celebration.readings)) throw new Error('Referências não disponíveis');
                if (dailyLoads.get(modal) !== controller) return;
                target.replaceChildren();
                const addText = (text) => {
                    const row = document.createElement('p');
                    row.textContent = String(text).replace(/[\u0000-\u001f]/g, ' ').slice(0, 220);
                    target.appendChild(row);
                };
                addText(celebration.title || 'Celebração do dia');
                let count = 0;
                celebration.readings.forEach(reading => {
                    if (!reading || typeof reading !== 'object') return;
                    if (modal.id === 'modalDailyGospel' && reading.type !== 'gospel') return;
                    const label = typeof reading.title === 'string' ? reading.title : 'Leitura';
                    const reference = typeof reading.ref === 'string' && reading.ref ? reading.ref : (typeof reading.start === 'string' ? reading.start : 'Confira na fonte');
                    addText(`${label}: ${reference}`);
                    count++;
                });
                if (!count) addText('Referências indisponíveis; consulte a fonte abaixo.');
                addText('Referências: API independente a partir da CNBB. Confira possíveis celebrações locais.');
            } catch (error) {
                if (dailyLoads.get(modal) === controller) target.textContent = 'Não foi possível confirmar as referências de hoje. Use os links das fontes abaixo.';
            } finally {
                clearTimeout(timer);
            }
        }

        window.abrirModalPorId = (id) => {
            const modal = document.getElementById(id);
            if (!modal || !modal.matches('.modal[role="dialog"]')) return;
            if (activeModal && activeModal !== modal) {
                activeModal.classList.remove('active');
                activeModal.setAttribute('aria-hidden', 'true');
            }
            if (!activeModal) lastModalTrigger = document.activeElement;
            activeModal = modal;
            modal.setAttribute('aria-hidden', 'false');
            modal.classList.add('active');
            document.body.classList.add('modal-open');
            if (modal.hasAttribute('data-daily-dialog')) {
                const dateLabel = modal.querySelector('[data-daily-date]');
                if (dateLabel) {
                    const today = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'America/Sao_Paulo' }).format(new Date());
                    dateLabel.textContent = `Data no horário de Brasília: ${today}. Confirme a data na página externa.`;
                }
                loadDailyReferences(modal);
            }
            requestAnimationFrame(() => {
                const focusables = getModalFocusables(modal);
                (focusables[0] || modal.querySelector('.modal-content') || modal).focus();
            });
        };
        window.fecharTodosModais = closeActiveModal;
        modals.forEach(modal => {
            if (!modal.classList.contains('active')) modal.setAttribute('aria-hidden', 'true');
            const content = modal.querySelector('.modal-content');
            if (content && !content.hasAttribute('tabindex')) content.setAttribute('tabindex', '-1');
        });

        // Delegação única de eventos para abrir/fechar modais, inclusive links já existentes.
        document.addEventListener('click', event => {
            const trigger = event.target.closest('[data-modal-target]');
            if (trigger) {
                event.preventDefault();
                lastModalTrigger = trigger;
                window.abrirModalPorId(trigger.getAttribute('data-modal-target'));
                return;
            }
            const closeButton = event.target.closest('.modal .close-button');
            if (closeButton) {
                closeActiveModal();
                return;
            }
            if (activeModal && event.target === activeModal) closeActiveModal();
        });

        document.addEventListener('keydown', event => {
            if (!activeModal) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeActiveModal();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusables = getModalFocusables(activeModal);
            if (!focusables.length) {
                event.preventDefault();
                activeModal.querySelector('.modal-content')?.focus();
                return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && (document.activeElement === first || !activeModal.contains(document.activeElement))) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !activeModal.contains(document.activeElement))) {
                event.preventDefault(); first.focus();
            }
        });

        // --- Aviso informativo de privacidade, sem consentimento publicitário ---
        const cookieBanner = document.getElementById('cookie-banner');
        const cookieAcceptBtn = document.getElementById('cookieAcceptBtn');
        const COOKIE_CONSENT_KEY = 'privacy_notice_dismissed';

        try {
            if (localStorage.getItem(COOKIE_CONSENT_KEY) === 'true') cookieBanner.classList.add('hidden');
        } catch (error) {
            console.info('O armazenamento local está indisponível; o aviso poderá reaparecer nesta visita.');
        }

        cookieAcceptBtn.addEventListener('click', () => {
            try { localStorage.setItem(COOKIE_CONSENT_KEY, 'true'); }
            catch (error) { console.info('Não foi possível guardar a preferência de ocultar o aviso.'); }
            cookieBanner.classList.add('hidden');
        });

        // Autenticação e Conversas usam a integração segura com Supabase adicionada ao final do arquivo.

        // ============================================================
        // PESQUISA DOS TÍTULOS DE ORAÇÕES, MISTÉRIOS E SEÇÕES
        // ============================================================
        const searchInput = document.getElementById('searchInput');
        const searchButton = document.getElementById('searchButton');
        const searchStatus = document.getElementById('searchStatus');
        const searchableButtons = [...document.querySelectorAll('.botao-misterio, .botao-secao')];
        const normalizeSearchText = value => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();

        const prayerCategories = [...document.querySelectorAll('.prayer-category')];

        function performSearch(query) {
            const normalizedQuery = normalizeSearchText(query);
            if (!normalizedQuery) {
                searchableButtons.forEach(button => { button.hidden = false; });
                prayerCategories.forEach(category => {
                    category.hidden = false;
                    category.open = category.id === 'misteriosGroup';
                });
                if (searchStatus) {
                    searchStatus.textContent = '';
                    searchStatus.classList.remove('is-visible');
                }
                return;
            }

            const matches = searchableButtons.filter(button => normalizeSearchText(button.textContent).includes(normalizedQuery));
            const matchingButtons = new Set(matches);
            let visibleResultCount = 0;
            prayerCategories.forEach(category => {
                const categoryButtons = searchableButtons.filter(button => category.contains(button));
                const titleMatches = normalizeSearchText(category.querySelector('.prayer-category-name')?.textContent).includes(normalizedQuery);
                const categoryMatches = titleMatches || categoryButtons.some(button => matchingButtons.has(button));
                category.hidden = !categoryMatches;
                category.open = categoryMatches;
                categoryButtons.forEach(button => {
                    const isMatch = titleMatches || matchingButtons.has(button);
                    button.hidden = !isMatch;
                    if (isMatch) visibleResultCount++;
                });
            });
            if (searchStatus) {
                searchStatus.textContent = visibleResultCount
                    ? `${visibleResultCount} ${visibleResultCount === 1 ? 'resultado encontrado' : 'resultados encontrados'} para “${query.trim()}”.`
                    : `Nenhum resultado encontrado para “${query.trim()}”. Tente outra palavra ou limpe a busca para ver todas as categorias.`;
                searchStatus.classList.add('is-visible');
            }
        }

        searchButton.addEventListener('click', () => performSearch(searchInput.value));
        searchInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); performSearch(searchInput.value); }
        });
        searchableButtons.forEach(button => button.addEventListener('click', () => {
            if (searchInput.value) {
                searchInput.value = '';
                performSearch('');
            }
        }));

        // Os componentes de conta e feedback são inicializados pela integração Supabase.

    });
