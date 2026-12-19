/** Nút lên đầu trang: hiện khi cuộn xuống quá 1 màn hình. */
(function () {
    'use strict';

    var btn = document.getElementById('back-to-top');
    if (!btn) return;

    var ticking = false;
    function update() {
        btn.classList.toggle('show', window.scrollY > window.innerHeight * 0.8);
        ticking = false;
    }

    window.addEventListener('scroll', function () {
        if (!ticking) {
            ticking = true;
            window.requestAnimationFrame(update);
        }
    }, { passive: true });

    btn.addEventListener('click', function () {
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
        // Đưa focus về đầu trang cho người dùng bàn phím / trình đọc màn hình
        var h = document.querySelector('.hero-title');
        if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    });

    update();
})();
