// ============================================================================
// Navis / DaiViet IoT — Firmware Version Archive & Gateway Hardware Detector
// Protects against flashing wrong-pin Legacy firmware (V4NEW2 vs V4NEW1 vs
// V4OLD vs V3 vs V-CANO vs V4ZENO vs V-HITEK vs V2 vs V1 vs NM04-S3 vs IRO).
// ============================================================================
(function (global) {
    'use strict';

    const BOARD_DEFINITIONS = {
        V4NEW2: {
            code: 'V4NEW2',
            shortLabel: 'V4NEW2',
            badgeCls: 'board-v4new2',
            title: 'Mạch V4NEW2 (Chuẩn LAN + Wi-Fi + 4G SIM)',
            pins: 'ETH(CLK17, 23/18) · SIM(TX33/RX14/PW12) · RS485(TX16/RX4/DE5) · LED(2/13/15)',
            defaultFwId: 'fw_43_177_V4NEW2',
            blocked: false,
        },
        V4NEW1: {
            code: 'V4NEW1',
            shortLabel: 'V4NEW1 (Đảo SIM)',
            badgeCls: 'board-warn',
            title: 'Mạch V4NEW1 (Đảo chân SIM TX14/RX33)',
            pins: 'ETH(CLK17, 23/18) · SIM(TX14/RX33/PW12) · RS485(TX16/RX4/DE5) · LED(2/13/15)',
            defaultFwId: 'fw_43_177_V4NEW1',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm bản V4NEW2 sẽ bị ngược chân TX/RX module SIM (33↔14) làm mất hẳn 4G!',
        },
        V4OLD: {
            code: 'V4OLD',
            shortLabel: 'V4OLD',
            badgeCls: 'board-warn',
            title: 'Mạch V4OLD đời đầu (SIM 12/13/18 · RS485 5/2/4)',
            pins: 'Wi-Fi + SIM(TX12/RX13/PW18) · RS485(TX5/RX2/DE4) · Không LAN',
            defaultFwId: 'fw_43_177_V4OLD',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm V4NEW2 sẽ kích chân PW12 đè lên chân SIM_TX(12) và sai chân RS485, mất kết nối 4G!',
        },
        V3: {
            code: 'V3',
            shortLabel: 'V3 (ETH · RS485 14/13/12)',
            badgeCls: 'board-v3',
            title: 'Mạch V3 Ethernet + Wi-Fi (Không module 4G)',
            pins: 'ETH(CLK17, 23/18) + Wi-Fi · RS485(TX14/RX13/DE12) · LED(16) · Không 4G',
            defaultFwId: 'fw_43_177_V3',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm V4NEW2 sẽ kéo chân ON_OFF_SIM(12) & LED(13) đè thẳng lên chân RS485 DE(12)/RX(13) của mạch V3!',
        },
        VCANO: {
            code: 'VCANO',
            shortLabel: 'V-CANO (CLK0)',
            badgeCls: 'board-special',
            title: 'Mạch V-CANO (Xung LAN ngoài GPIO0 · RS485 17/16)',
            pins: 'ETH(Ext CLK0, 23/18) · SIM(TX4/RX33/PW27) · RS485(TX17/RX16 Auto) · LED(15/2)',
            defaultFwId: 'fw_43_177_VCANO',
            blocked: false,
            riskIfV4New2: 'NGUY HIỂM: Mạch V-CANO dùng xung LAN GPIO0 & RS485 ở GPIO17. Nạp nhầm V4NEW2 (xung 50MHz ở GPIO17 + sai chân SIM) sẽ MẤT CẢ LAN LẪN 4G không lên lại được!',
        },
        V4ZENO: {
            code: 'V4ZENO',
            shortLabel: 'V4ZENO (CLK0)',
            badgeCls: 'board-special',
            title: 'Mạch V4ZENO (Xung LAN ngoài GPIO0 · SIM 26/27/25)',
            pins: 'ETH(Ext CLK0, 23/18) · SIM(TX26/RX27/PW25) · RS485(TX16/RX17 Auto) · LED(12/5/13)',
            defaultFwId: 'fw_43_177_V4ZENO',
            blocked: false,
            riskIfV4New2: 'NGUY HIỂM: Mạch V4ZENO dùng xung LAN GPIO0 & SIM 26/27/25. Nạp nhầm V4NEW2 (xung 50MHz GPIO17) sẽ MẤT CẢ LAN LẪN 4G không kết nối lại được!',
        },
        VHITEK: {
            code: 'VHITEK',
            shortLabel: 'V-HITEK',
            badgeCls: 'board-special',
            title: 'Mạch V-HITEK (SIM 16/17/26 · RS485 2/15)',
            pins: 'ETH(CLK17, 23/18) · SIM(TX16/RX17/PW26) · RS485(TX2/RX15 Auto) · LED(12/13/14)',
            defaultFwId: 'fw_43_177_VHITEK',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm V4NEW2 sẽ sai toàn bộ chân SIM (16/17/26) và RS485 (2/15)!',
        },
        V2: {
            code: 'V2',
            shortLabel: 'V2 (Wi-Fi)',
            badgeCls: 'board-wifi',
            title: 'Mạch V2 Wi-Fi (RS485 4/15/2 · LED 32/33/25)',
            pins: 'Chỉ Wi-Fi · RS485(TX4/RX15/DE2) · LED(32/33/25) · Không LAN/4G',
            defaultFwId: 'fw_43_177_V2',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm V4NEW2 sẽ bật RMII Ethernet đè lên GPIO25..27, SIM TX33 đè LED33 và sai hoàn toàn chân RS485 (4/15/2)!',
        },
        V1: {
            code: 'V1',
            shortLabel: 'V1 (Wi-Fi)',
            badgeCls: 'board-wifi',
            title: 'Mạch V1 Wi-Fi đời đầu (RS485 4/5/16 · LED 12/14/27)',
            pins: 'Chỉ Wi-Fi · RS485(TX4/RX5/DE16) · LED(12/14/27) · Không LAN/4G',
            defaultFwId: 'fw_43_177_V1',
            blocked: false,
            riskIfV4New2: 'Nạp nhầm V4NEW2 sẽ bật RMII Ethernet/SIM đè lên GPIO12/14/27 và sai chân RS485 (4/5/16)!',
        },
        VICC: {
            code: 'VICC',
            shortLabel: 'VICC (Đặc biệt)',
            badgeCls: 'board-blocked',
            title: 'Mạch VICC chuyên biệt (LED 23 · SIM 18/19/32)',
            pins: 'Mạch chuyên biệt VICC (LED 23, SIM 18/19) — Cần bản build riêng',
            defaultFwId: null,
            blocked: true,
            riskIfV4New2: 'Mạch VICC dùng chân chuyên biệt (GPIO 23/18/19), tuyệt đối không nạp chung bản V4NEW2!',
        },
        NM04_S3: {
            code: 'NM04_S3',
            shortLabel: '🚫 NM04 (ESP32-S3)',
            badgeCls: 'board-blocked',
            title: 'Gateway PLC NM04 (Chip ESP32-S3)',
            pins: 'Vi điều khiển ESP32-S3 — Dùng trang /firmware-tool-nm04',
            defaultFwId: null,
            blocked: true,
            riskIfV4New2: 'CẤM NẠP: Đây là mạch NM04 chạy chip ESP32-S3! Phải dùng trang /firmware-tool-nm04, không nạp file ESP32 thường!',
        },
        IRO_STM32: {
            code: 'IRO_STM32',
            shortLabel: '🚫 IRO (STM32)',
            badgeCls: 'board-blocked',
            title: 'Bo Máy Lọc Nước IRO (ESP32 + STM32)',
            pins: 'Bo điều khiển máy lọc nước IRO — KHÔNG PHẢI Gateway RS485',
            defaultFwId: null,
            blocked: true,
            riskIfV4New2: 'CẤM NẠP: Đây là bo máy lọc nước IRO (ESP32 + STM32), tuyệt đối không nạp Firmware Gateway RS485!',
        },
        PRO_MULTI: {
            code: 'PRO_MULTI',
            shortLabel: '⚡ FW PRO (Đa mạch)',
            badgeCls: 'board-pro',
            title: 'Đang chạy Firmware Gateway Pro (50.xxx PRO)',
            pins: 'Tự nhận diện qua MQTT-Pro (V4NEW2 / V3 / V-CANO / V4ZENO...)',
            defaultFwId: null,
            blocked: false,
            riskIfV4New2: 'Thiết bị đang chạy FW PRO (50.xxx) nhưng chưa xác định rõ mã PCB gốc — hãy kiểm tra đúng loại bo trước khi hạ về FW cũ!',
        },
        UNKNOWN: {
            code: 'UNKNOWN',
            shortLabel: '❓ Chưa rõ mạch',
            badgeCls: 'board-unknown',
            title: 'Chưa nhận diện được loại mạch (Thiết bị chưa gửi Fw/State)',
            pins: 'Chưa có chuỗi Fw trên Cloud — Hãy kiểm tra thực tế bo mạch trước khi gửi OTA!',
            defaultFwId: null,
            blocked: false,
        },
    };

    function getBoardDef(code) {
        return BOARD_DEFINITIONS[code] || BOARD_DEFINITIONS.UNKNOWN;
    }

    /**
     * Detect exact Gateway PCB hardware type from deviceId + fw + raw Gate State
     * (+ optional hwHint from mqtt-pro.iotdaiviet.com for 50.xxx PRO devices).
     */
    function detectGatewayBoard(info) {
        const devId = String(info?.deviceId || '').trim();
        const fw = String(info?.fw || '').trim();
        const raw = String(info?.raw || '').trim();
        const hwHint = String(info?.hwProfile || info?.hw || '').trim().toUpperCase();
        const combined = `${fw} | ${raw}`;
        const upper = combined.toUpperCase();

        // 1. Non-RS485-Gateway products that MUST be hard-blocked!
        if (/^NM04-/i.test(devId) || /\bNM04\b/i.test(combined) || /ESP32-S3/i.test(combined)) {
            return { ...getBoardDef('NM04_S3'), detectedFrom: fw || devId, isRunningPro: false };
        }
        if (/^IRO-/i.test(devId) || /STM32_fw|ESP32_fw/i.test(combined) || fw === '0.990') {
            return { ...getBoardDef('IRO_STM32'), detectedFrom: fw || devId, isRunningPro: false };
        }

        const isRunningPro = /\b5\d\.\d+\s*PRO\b/i.test(combined) || /\bPRO\b/.test(fw);

        // 2. Explicit hardware profile hint (e.g. from MQTT-Pro or HWPROF/HWBOARD marker)
        if (hwHint && BOARD_DEFINITIONS[hwHint] && hwHint !== 'PRO_MULTI' && hwHint !== 'UNKNOWN') {
            return {
                ...getBoardDef(hwHint),
                detectedFrom: isRunningPro ? `${fw} (Bo gốc: ${hwHint})` : (fw || hwHint),
                isRunningPro,
            };
        }

        // 3. Parse Legacy FW board suffix accurately (order matters!)
        if (/V-?CANO\b/i.test(upper)) {
            return { ...getBoardDef('VCANO'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/V4?ZENO\b|ZENO\b/i.test(upper)) {
            return { ...getBoardDef('V4ZENO'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/V-?HITEK\b/i.test(upper)) {
            return { ...getBoardDef('VHITEK'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/V4NEW1\b|V4N1\b/i.test(upper)) {
            return { ...getBoardDef('V4NEW1'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/V4OLD\b/i.test(upper)) {
            return { ...getBoardDef('V4OLD'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/\bVICC\b|\b13\.15\s+ICC\b/i.test(upper)) {
            return { ...getBoardDef('VICC'), detectedFrom: fw || raw, isRunningPro };
        }
        // Note: "43.173 V4NEW" is the 12-char truncated form of "43.173 V4NEW2"
        if (/V4NEW2?\b/i.test(upper)) {
            return { ...getBoardDef('V4NEW2'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/(?:^|[\s,_-])V3(?:\b|[,;\s]|$)/i.test(upper)) {
            return { ...getBoardDef('V3'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/(?:^|[\s,_-])V2(?:\b|[,;\s]|$)/i.test(upper)) {
            return { ...getBoardDef('V2'), detectedFrom: fw || raw, isRunningPro };
        }
        if (/(?:^|[\s,_-])V1(?:\b|[,;\s]|$)/i.test(upper)) {
            return { ...getBoardDef('V1'), detectedFrom: fw || raw, isRunningPro };
        }

        if (isRunningPro) {
            return { ...getBoardDef('PRO_MULTI'), detectedFrom: fw || '50.xxx PRO', isRunningPro: true };
        }

        return { ...getBoardDef('UNKNOWN'), detectedFrom: fw || 'Chưa có dữ liệu Fw', isRunningPro: false };
    }

    function findAsciiInBytes(buf, needle, startOffset = 0) {
        const nb = new TextEncoder().encode(needle);
        for (let i = Math.max(0, startOffset); i <= buf.length - nb.length; i++) {
            let ok = true;
            for (let j = 0; j < nb.length; j++) {
                if (buf[i + j] !== nb[j]) { ok = false; break; }
            }
            if (ok) return i;
        }
        return -1;
    }

    function readCString(buf, off, maxLen) {
        let s = '';
        for (let i = 0; i < maxLen && off + i < buf.length && buf[off + i] !== 0; i++) {
            const c = buf[off + i];
            if (c < 0x20 || c >= 0x7f) break;
            s += String.fromCharCode(c);
        }
        return s;
    }

    /**
     * Inspect an ESP32 .bin Uint8Array to extract its compiled Board Profile,
     * Version string, FWNUM, MQTT Server profile, and Device ID placeholder.
     */
    function inspectBinaryBuffer(buffer) {
        if (!buffer || buffer.length < 64 || buffer[0] !== 0xE9) {
            return { valid: false, board: 'UNKNOWN', isPro: false, version: '', versionNum: 0, mqttServer: '' };
        }

        // 1) Explicit HWBOARD:<CODE> marker (Legacy 43.175 multi-board builds)
        let explicitBoard = '';
        const hbOff = findAsciiInBytes(buffer, 'HWBOARD:');
        if (hbOff >= 0) {
            explicitBoard = readCString(buffer, hbOff + 8, 16).trim().toUpperCase();
        }

        // 2) Gateway Pro HWPROF:<CODE> 15-byte marker ("50.xxx PRO" supports dynamic HWPROF!)
        // Skip short literal "HWPROF:\0" from strncmp() and locate actual 15-byte slot "HWPROF:V4NEW2  "
        let isPro = false;
        let hwProf = '';
        let hpSlotOff = -1;
        let hpSearch = 0;
        while (hpSearch <= buffer.length - 15) {
            const p = findAsciiInBytes(buffer, 'HWPROF:', hpSearch);
            if (p < 0 || p > buffer.length - 15) break;
            isPro = true;
            let validSlot = true;
            for (let k = 7; k < 15; k++) {
                const c = buffer[p + k];
                const ok = (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || c === 0x20 || c === 0x2D || c === 0x5F;
                if (!ok) { validSlot = false; break; }
            }
            if (validSlot) {
                hpSlotOff = p;
                hwProf = readCString(buffer, p + 7, 8).trim().toUpperCase();
                break;
            }
            hpSearch = p + 7;
        }

        // 3) Scan ALL occurrences of version suffixes (skipping HWBOARD:/HWPROF: tags!)
        let version = '';
        const suffixes = [
            ' PRO', 'V4NEW2', 'V4NEW1', 'V4OLD', 'V4ZENO', 'V-CANO', 'V-HITEK', 'V-hitek',
            'V4NEW', ' V3', ' V2', ' V1', 'VICC', 'NM04'
        ];
        outerVersionLoop:
        for (const suf of suffixes) {
            let searchFrom = 0;
            while (searchFrom < buffer.length) {
                const p = findAsciiInBytes(buffer, suf, searchFrom);
                if (p < 0) break;
                searchFrom = p + suf.length;
                if (p <= 1) continue;
                let st = p;
                while (st > 0 && buffer[st - 1] >= 0x20 && buffer[st - 1] < 0x7f && (p - st) < 16) st--;
                const cand = readCString(buffer, st, 28).trim();
                const mVer = cand.match(/(\d{1,2}\.\d{1,4}\s*[A-Za-z0-9_-]+(?:\s+[A-Za-z0-9_-]+)?)/);
                if (mVer && /^\d{1,2}\.\d{1,4}/.test(cand)) {
                    version = mVer[1].trim();
                    if (/\b5\d\.\d+\s+PRO/i.test(version)) isPro = true;
                    break outerVersionLoop;
                }
            }
        }

        // 4) FWNUM:<N>
        let versionNum = 0;
        const fnOff = findAsciiInBytes(buffer, 'FWNUM:');
        if (fnOff >= 0) {
            versionNum = parseInt(readCString(buffer, fnOff + 6, 10).replace(/[^0-9]/g, ''), 10) || 0;
        }
        if (!versionNum && version) {
            const m = version.match(/^\d+\.(\d+)/);
            if (m) versionNum = parseInt(m[1], 10) || 0;
        }

        // 5) MQSRV:<clearblade|daiviet>
        let mqttServer = '';
        const msOff = findAsciiInBytes(buffer, 'MQSRV:');
        if (msOff >= 0) {
            mqttServer = readCString(buffer, msOff + 6, 16).trim();
        }

        let board = explicitBoard || hwProf;
        if (!board) {
            const det = detectGatewayBoard({ fw: version });
            board = det.code;
        }
        if (isPro && !explicitBoard) {
            board = hwProf || 'PRO_MULTI';
        }

        return {
            valid: true,
            board,
            boardDef: getBoardDef(board),
            isPro,
            canPatchHwProf: hpSlotOff >= 0,
            hwProfOffset: hpSlotOff,
            version,
            versionNum,
            mqttServer,
        };
    }

    /**
     * Evaluate pin/board compatibility between a target Gateway and a selected .bin!
     * Returns:
     *   status: 'ok' | 'blocked' | 'mismatch' | 'unknown_device'
     *   canAutoSwitch: boolean
     *   recommendedFwId: string | null
     *   message: Vietnamese explanation
     */
    function checkCompatibility(deviceBoardInfo, binInspectInfo, catalogManifest) {
        if (!deviceBoardInfo) {
            return { status: 'unknown_device', canAutoSwitch: false, recommendedFwId: null, message: '' };
        }
        if (deviceBoardInfo.blocked) {
            return {
                status: 'blocked',
                canAutoSwitch: false,
                recommendedFwId: null,
                message: deviceBoardInfo.riskIfV4New2 || `Thiết bị thuộc dòng ${deviceBoardInfo.title} — Không được nạp FW Gateway RS485 này!`,
            };
        }
        if (!binInspectInfo || !binInspectInfo.valid) {
            return { status: 'unknown_bin', canAutoSwitch: false, recommendedFwId: null, message: 'Chưa nạp file .bin hợp lệ.' };
        }

        // Gateway Pro universal binary has patchable HWPROF table -> auto-patches any of the 9 boards!
        if (binInspectInfo.isPro && binInspectInfo.canPatchHwProf) {
            if (deviceBoardInfo.code === 'UNKNOWN' || deviceBoardInfo.code === 'PRO_MULTI') {
                return {
                    status: 'ok',
                    canAutoSwitch: false,
                    recommendedFwId: null,
                    message: '⚡ File FW PRO Đa Mạch: Hỗ trợ chọn & tự vá chân cho cả 9 loại bo mạch Gateway ngay trên trình duyệt!',
                };
            }
            return {
                status: 'ok',
                canAutoSwitch: false,
                recommendedFwId: null,
                autoPatchHwProf: deviceBoardInfo.code,
                message: `⚡ TƯƠNG THÍCH 100% (FW PRO ĐA MẠCH): Tự động vá chân HWPROF=${deviceBoardInfo.code} (${deviceBoardInfo.pins}) trước khi nạp!`,
            };
        }

        if (deviceBoardInfo.code === 'UNKNOWN' || deviceBoardInfo.code === 'PRO_MULTI') {
            return {
                status: 'unknown_device',
                canAutoSwitch: false,
                recommendedFwId: null,
                message: deviceBoardInfo.code === 'PRO_MULTI'
                    ? 'Thiết bị đang chạy FW PRO (50.xxx) chưa rõ mã PCB gốc — hãy kiểm tra kỹ loại bo mạch (V4NEW2 / V3 / V-CANO / V4ZENO) trước khi gửi FW cũ!'
                    : 'Thiết bị chưa có lịch sử chuỗi Fw trên Cloud — hãy xác nhận đúng loại bo mạch vật lý trước khi nạp!',
            };
        }

        // Exact board match!
        if (binInspectInfo.board === deviceBoardInfo.code) {
            return {
                status: 'ok',
                canAutoSwitch: false,
                recommendedFwId: deviceBoardInfo.defaultFwId,
                message: `✅ KHỚP CHÂN MẠCH [${deviceBoardInfo.code}]: ${deviceBoardInfo.pins}`,
            };
        }

        // MISMATCH! E.g. Target is V3 / VCANO / V4ZENO / V4NEW1 / V2 / V1, but selected binary is V4NEW2!
        const recId = deviceBoardInfo.defaultFwId ||
            (catalogManifest?.boards?.[deviceBoardInfo.code]?.defaultFwId) || null;
        const hasRecInCatalog = !!(recId && catalogManifest?.versions?.some(v => v.id === recId));
        const riskDetail = deviceBoardInfo.riskIfV4New2 ||
            `Thiết bị là mạch [${deviceBoardInfo.code}: ${deviceBoardInfo.pins}] nhưng file .bin đang chọn là mạch [${binInspectInfo.board}: ${binInspectInfo.boardDef?.pins || ''}]!`;

        return {
            status: 'mismatch',
            canAutoSwitch: hasRecInCatalog,
            recommendedFwId: hasRecInCatalog ? recId : null,
            message: `⚠️ SAI LOẠI MẠCH GATEWAY (${deviceBoardInfo.code} ≠ ${binInspectInfo.board})! ${riskDetail}`,
        };
    }

    /**
     * Try querying MQTT-Pro server to resolve the underlying physical PCB (`hwProfile`)
     * for devices currently running `50.xxx PRO` (non-blocking, 2.5s timeout).
     */
    async function resolveProHardwareBoard(deviceId) {
        if (!deviceId) return null;
        try {
            const ctrl = new AbortController();
            const tid = setTimeout(() => ctrl.abort(), 2600);
            const resp = await fetch(
                `https://mqtt-pro.iotdaiviet.com/api/v3/public/board-detect/${encodeURIComponent(deviceId)}`,
                { signal: ctrl.signal }
            );
            clearTimeout(tid);
            if (!resp.ok) return null;
            const data = await resp.json();
            if (data && data.ok && data.hwProfile) {
                return String(data.hwProfile).toUpperCase();
            }
        } catch (_) {}
        return null;
    }

    async function loadManifest() {
        const isFile = window.location.protocol === 'file:';
        const urls = isFile
            ? ['https://navis.iotdaiviet.com/firmware-tool/firmware/versions/manifest.json']
            : ['firmware/versions/manifest.json', 'https://navis.iotdaiviet.com/firmware-tool/firmware/versions/manifest.json'];
        for (const u of urls) {
            try {
                const r = await fetch(u, { cache: 'no-cache' });
                if (r.ok) return await r.json();
            } catch (_) {}
        }
        return null;
    }

    global.NavisFwCatalog = {
        BOARD_DEFINITIONS,
        getBoardDef,
        detectGatewayBoard,
        inspectBinaryBuffer,
        checkCompatibility,
        resolveProHardwareBoard,
        loadManifest,
    };
})(window);
