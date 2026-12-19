/**
 * Form đăng ký học – lớp bảo vệ phía trình duyệt.
 *
 * LƯU Ý BẢO MẬT: mọi kiểm tra ở đây chỉ để cải thiện trải nghiệm và chặn
 * bot đơn giản. Việc "mỗi SĐT + tên bé chỉ đăng ký 1 lần", chống spam và
 * chống tấn công PHẢI được thực thi lại ở server (UNIQUE key, rate-limit,
 * captcha). Backend: apps-script/Code.gs (Google Sheet). Không tin dữ liệu từ client.
 */
(function () {
    'use strict';

    var form = document.getElementById('register-form');
    if (!form) return;

    var statusBox = document.getElementById('form-status');
    var submitBtn = document.getElementById('submit-btn');
    var ENDPOINT = form.getAttribute('data-endpoint') || '';
    var SITEKEY = form.getAttribute('data-recaptcha-sitekey') || '';
    var captchaId = null;

    // Google reCAPTCHA v2 (tùy chọn): chỉ tải khi đã cấu hình site key
    if (SITEKEY) {
        window.onRecaptchaLoad = function () {
            captchaId = window.grecaptcha.render('captcha', { sitekey: SITEKEY });
        };
        var rc = document.createElement('script');
        rc.src = 'https://www.google.com/recaptcha/api.js?onload=onRecaptchaLoad&render=explicit&hl=vi';
        rc.async = true;
        rc.defer = true;
        document.head.appendChild(rc);
    }
    var STORAGE_KEY = 'ctt_registered_v1';
    var COOLDOWN_MS = 60 * 1000;      // tối thiểu 60s giữa 2 lần gửi
    var MIN_FILL_MS = 4 * 1000;       // điền form nhanh hơn 4s => nghi bot
    var openedAt = Date.now();

    var PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;                 // di động VN 10 số
    var NAME_RE = /^[\p{L}][\p{L}\s'.-]{1,59}$/u;         // chỉ chữ cái (có dấu), khoảng trắng

    function normalizePhone(v) {
        v = String(v).replace(/[\s.\-()]/g, '');
        if (v.indexOf('+84') === 0) v = '0' + v.slice(3);
        else if (v.indexOf('84') === 0 && v.length === 11) v = '0' + v.slice(2);
        return v;
    }

    function cleanName(v) {
        return String(v).replace(/\s+/g, ' ').trim();
    }

    // Khóa so trùng: bỏ dấu, chữ thường, gộp khoảng trắng ("Nguyễn  Minh An" == "nguyen minh an")
    function nameKey(v) {
        return cleanName(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    }

    function readStore() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { keys: [], last: 0 }; }
        catch (e) { return { keys: [], last: 0 }; }
    }

    function writeStore(st) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch (e) { /* private mode */ }
    }

    function setError(name, msg) {
        var el = form.querySelector('.error[data-for="' + name + '"]');
        var input = form.elements[name];
        if (el) el.textContent = msg || '';
        if (input && input.classList) input.classList.toggle('invalid', !!msg);
    }

    function showStatus(type, msg) {
        statusBox.className = 'form-status full ' + type;
        statusBox.textContent = msg;
    }

    function validate(data) {
        var ok = true;
        ['child_name', 'birth_year', 'parent_name', 'phone', 'consent'].forEach(function (f) { setError(f, ''); });

        if (!NAME_RE.test(data.child_name)) { setError('child_name', 'Vui lòng nhập họ tên bé (chỉ gồm chữ cái).'); ok = false; }
        if (['2020', '2021'].indexOf(data.birth_year) === -1) { setError('birth_year', 'Vui lòng chọn năm sinh 2020 hoặc 2021.'); ok = false; }
        if (!NAME_RE.test(data.parent_name)) { setError('parent_name', 'Vui lòng nhập họ tên phụ huynh.'); ok = false; }
        if (!PHONE_RE.test(data.phone)) { setError('phone', 'Số điện thoại không hợp lệ (10 số, bắt đầu bằng 03/05/07/08/09).'); ok = false; }
        if (!data.consent) { setError('consent', 'Vui lòng đồng ý để cô liên hệ tư vấn.'); ok = false; }
        return ok;
    }

    // Chỉ cho nhập số / khoảng trắng / dấu + vào ô SĐT
    form.elements.phone.addEventListener('input', function () {
        this.value = this.value.replace(/[^\d\s+]/g, '');
    });

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (submitBtn.disabled) return;

        var data = {
            child_name: cleanName(form.elements.child_name.value),
            birth_year: form.elements.birth_year.value,
            parent_name: cleanName(form.elements.parent_name.value),
            phone: normalizePhone(form.elements.phone.value),
            note: String(form.elements.note.value).trim().slice(0, 300),
            consent: form.elements.consent.checked
        };

        if (!validate(data)) {
            showStatus('err', 'Vui lòng kiểm tra lại các ô được đánh dấu.');
            return;
        }

        // 1. Chống bot – chỉ xét SAU khi dữ liệu đã hợp lệ, để người thật luôn thấy đúng lỗi
        if (form.elements.website.value !== '') {
            showStatus('ok', 'Cảm ơn anh/chị! Cô Thảo sẽ liên hệ sớm.'); // honeypot: không báo lỗi cho bot
            return;
        }
        if (Date.now() - openedAt < MIN_FILL_MS) {
            showStatus('warn', 'Anh/chị vui lòng kiểm tra lại thông tin rồi bấm Gửi lần nữa.');
            return;
        }

        // 2. Chặn trùng & gửi dồn trên cùng thiết bị (server vẫn phải kiểm tra lại)
        var st = readStore();
        var key = data.phone + '|' + nameKey(data.child_name);
        if (st.keys.indexOf(key) !== -1) {
            showStatus('warn', 'Bé ' + data.child_name + ' với SĐT ' + data.phone + ' đã được đăng ký. Cô Thảo sẽ liên hệ anh/chị sớm ạ.');
            return;
        }
        var wait = st.last + COOLDOWN_MS - Date.now();
        if (wait > 0) {
            showStatus('warn', 'Anh/chị vừa gửi đăng ký. Vui lòng đợi ' + Math.ceil(wait / 1000) + ' giây rồi thử lại.');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang gửi...';

        function done(type, msg, saved) {
            if (saved) {
                st.keys.push(key);
                st.last = Date.now();
                writeStore(st);
                form.reset();
            }
            submitBtn.disabled = false;
            submitBtn.textContent = 'Gửi đăng ký';
            showStatus(type, msg);
        }

        if (!ENDPOINT) {
            // Bản preview: chưa nối backend
            setTimeout(function () {
                done('ok', '(Bản xem trước) Đăng ký của bé ' + data.child_name + ' đã hợp lệ. Khi nối server, dữ liệu sẽ được lưu và cô Thảo sẽ liên hệ qua SĐT/Zalo ' + data.phone + '.', true);
            }, 600);
            return;
        }

        var captchaToken = '';
        if (SITEKEY) {
            captchaToken = (window.grecaptcha && captchaId !== null) ? window.grecaptcha.getResponse(captchaId) : '';
            if (!captchaToken) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Gửi đăng ký';
                showStatus('err', 'Vui lòng tích vào ô "Tôi không phải người máy".');
                return;
            }
        }

        var ctrl = ('AbortController' in window) ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);

        // Google Apps Script không hỗ trợ CORS preflight => gửi text/plain (simple request).
        // Server vẫn parse JSON và luôn trả HTTP 200 kèm { status }.
        fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            redirect: 'follow',
            signal: ctrl ? ctrl.signal : undefined,
            body: JSON.stringify({
                child_name: data.child_name,
                birth_year: data.birth_year,
                parent_name: data.parent_name,
                phone: data.phone,
                note: data.note,
                website: form.elements.website.value,
                captcha: captchaToken
            })
        }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        }).then(function (out) {
            switch (out && out.status) {
                case 'created':
                    return done('ok', 'Đăng ký thành công! Cô Thảo sẽ liên hệ anh/chị qua SĐT/Zalo ' + data.phone + ' sớm nhất.', true);
                case 'duplicate':
                    return done('warn', 'Bé ' + data.child_name + ' với SĐT ' + data.phone + ' đã được đăng ký trước đó. Cô Thảo sẽ liên hệ anh/chị sớm ạ.', true);
                case 'rate_limited':
                    return done('warn', 'Anh/chị vừa gửi đăng ký. Vui lòng thử lại sau ít phút.', false);
                case 'invalid':
                    if (out.reason && window.console) console.warn('Đăng ký bị từ chối:', out.reason);
                    (out.fields || []).forEach(function (f) { setError(f, 'Thông tin chưa hợp lệ.'); });
                    return done('err', (out.fields || []).indexOf('captcha') !== -1
                        ? 'Xác minh chưa thành công, vui lòng thử lại.' + (out.reason ? ' (mã: ' + out.reason + ')' : '')
                        : 'Vui lòng kiểm tra lại các ô được đánh dấu.', false);
                default:
                    return done('err', 'Có lỗi xảy ra. Anh/chị vui lòng gọi hoặc nhắn Zalo cho cô: 0397 541 433.', false);
            }
        }).catch(function () {
            done('err', 'Không gửi được do lỗi kết nối. Anh/chị vui lòng gọi hoặc nhắn Zalo cho cô: 0397 541 433.', false);
        }).then(function () {
            clearTimeout(timer);
            if (SITEKEY && window.grecaptcha && captchaId !== null) window.grecaptcha.reset(captchaId);
        });
    });
})();
