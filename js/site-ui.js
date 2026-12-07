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

            catholicRadio.load();
            const playPromise = catholicRadio.play();
            if (playPromise !== undefined) {
                playPromise.then(() => {
                    if (attemptId !== radioAttemptId) return;
                    isConnecting = false;
                    radioPlayerButton.className = 'playing';
                    radioPlayerButton.textContent = '❚❚';
                    radioStatus.textContent = 'Tocando Rádio Aparecida';
                }).catch(err => {
                    if (attemptId !== radioAttemptId) return;
                    isConnecting = false;
                    console.warn('Bloqueio ou falha de reprodução:', err);
                    radioPlayerButton.className = '';
                    radioPlayerButton.textContent = '▶';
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
        });

        catholicRadio.addEventListener('error', () => {
            if (!catholicRadio.hasAttribute('src')) return;
            isConnecting = false;
            radioPlayerButton.className = '';
            radioPlayerButton.textContent = '▶';
            radioStatus.textContent = 'A Rádio Aparecida está indisponível no momento. Confira sua conexão e tente novamente.';
        });

        // --- Gerenciador de Modais (geral) ---
        const modals = document.querySelectorAll('.modal');
        const modalButtons = document.querySelectorAll('[data-modal-target]');
        const closeButtons = document.querySelectorAll('.close-button');

        window.abrirModalPorId = (id) => {
            const modal = document.getElementById(id);
            if (modal) {
                fecharTodosModais();
                modal.classList.add('active');
                document.body.classList.add('modal-open');
            }
        };

        const fecharTodosModais = () => {
            modals.forEach(m => m.classList.remove('active'));
            document.body.classList.remove('modal-open');
        };
        window.fecharTodosModais = fecharTodosModais;

        modalButtons.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const targetId = btn.getAttribute('data-modal-target');
                abrirModalPorId(targetId);
            });
        });

        closeButtons.forEach(btn => {
            btn.addEventListener('click', fecharTodosModais);
        });

        modals.forEach(modal => {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) fecharTodosModais();
            });
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') fecharTodosModais();
        });

        // --- Aviso informativo de privacidade, sem consentimento publicitário ---
        const cookieBanner = document.getElementById('cookie-banner');
        const cookieAcceptBtn = document.getElementById('cookieAcceptBtn');
        const COOKIE_CONSENT_KEY = 'privacy_notice_dismissed';

        if (localStorage.getItem(COOKIE_CONSENT_KEY) === 'true') {
            cookieBanner.classList.add('hidden');
        }

        cookieAcceptBtn.addEventListener('click', () => {
            localStorage.setItem(COOKIE_CONSENT_KEY, 'true');
            cookieBanner.classList.add('hidden');
        });

        // Autenticação e Conversas usam a integração segura com Supabase adicionada ao final do arquivo.

        // ============================================================
        // PESQUISA FUNCIONAL
        // ============================================================

        const searchInput = document.getElementById('searchInput');
        const searchButton = document.getElementById('searchButton');
        const allButtons = document.querySelectorAll('.botao-misterio, .botao-secao');

        function performSearch(query) {
            const q = query.toLowerCase().trim();
            if (!q) {
                allButtons.forEach(btn => btn.style.display = '');
                const existingMsg = document.getElementById('searchNoResults');
                if (existingMsg) existingMsg.remove();
                return;
            }
            let found = false;
            allButtons.forEach(btn => {
                const text = btn.textContent.toLowerCase();
                if (text.includes(q)) {
                    btn.style.display = '';
                    found = true;
                } else {
                    btn.style.display = 'none';
                }
            });
            const existingMsg = document.getElementById('searchNoResults');
            if (!found) {
                if (!existingMsg) {
                    const msg = document.createElement('p');
                    msg.id = 'searchNoResults';
                    msg.style.textAlign = 'center';
                    msg.style.color = '#ffd6e0';
                    msg.style.margin = '2rem 0';
                    msg.style.fontSize = '1.1rem';
                    msg.textContent = `Nenhum resultado encontrado para "${q}". Tente outra palavra.`;
                    document.querySelector('main').appendChild(msg);
                }
            } else {
                if (existingMsg) existingMsg.remove();
            }
        }

        searchButton.addEventListener('click', () => {
            performSearch(searchInput.value);
        });

        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                performSearch(searchInput.value);
            }
        });

        allButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                searchInput.value = '';
                performSearch('');
            });
        });

        // Os componentes de conta e feedback são inicializados pela integração Supabase.

    });
