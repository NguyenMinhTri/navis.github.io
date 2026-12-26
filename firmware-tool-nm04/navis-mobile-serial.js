// ============================================================================
// Navis / DaiViet IoT — Universal Mobile Serial Transport Layer (v1.0)
// Enables direct cable flashing of blank ESP32 / ESP32-S3 Gateway boards from:
//   1) Android Chrome / Edge + USB-OTG Cable via WebUSB (`navigator.usb`)
//      - WCH CH340 / CH341 (0x1A86:0x7523, 0x5523, 0xE523) — vendor in-place baud & DTR/RTS
//      - WCH CH342 / CH343 / CH9102 / CH9101 (0x1A86:0x55D2..0x55D8) — CDC + WCH vendor
//      - Silicon Labs CP2102 / CP2104 / CP210x (0x10C4:0xEA60, 0xEA70)
//      - FTDI FT232R / FT231X / FT230X / FT2232 (0x0403:0x6001..0x6015) + 2-byte status strip
//      - Prolific PL2303 / HX / TA / GC (0x067B:0x2303, 0x23A3..0x23D3)
//      - Standard USB CDC-ACM & Espressif Native USB Serial/JTAG (0x303A:0x1001, 0x0002)
//   2) iOS (via Bluefy WebBLE browser) & Android via BLE-UART Bridge Dongle (`navigator.bluetooth`)
//      - Supports Navis BLE-Flasher Service (with remote baud + DTR/RTS IO0/EN bootloader pulse),
//        Nordic UART Service (6E400001-...), and HM-10/JDY-23 UART (0000FFE0-...)
//   3) Full Merged Factory Image Builder (0x0000: bootloader + partition + otadata + patched app)
//      for 1-tap iPhone USB-C Ethernet (CDC-NCM 192.168.7.1) / Wi-Fi Pocket Bridge flashing!
// ============================================================================
(function (global) {
    'use strict';

    const USB_DEVICE_FILTERS = [
        // WCH CH340 / CH341 / CH342 / CH343 / CH9102
        { vendorId: 0x1A86, productId: 0x7523 }, // CH340 / CH341
        { vendorId: 0x1A86, productId: 0x5523 }, // CH341A UART
        { vendorId: 0x1A86, productId: 0xE523 }, // CH330
        { vendorId: 0x1A86, productId: 0x55D2 }, // CH342
        { vendorId: 0x1A86, productId: 0x55D3 }, // CH343
        { vendorId: 0x1A86, productId: 0x55D4 }, // CH9102
        { vendorId: 0x1A86, productId: 0x55D5 }, // CH9104
        { vendorId: 0x1A86, productId: 0x55D7 }, // CH9101
        { vendorId: 0x1A86 },
        // Silicon Labs CP210x
        { vendorId: 0x10C4, productId: 0xEA60 }, // CP2102 / CP2104 / CP2102N
        { vendorId: 0x10C4, productId: 0xEA70 }, // CP2105
        { vendorId: 0x10C4 },
        // FTDI
        { vendorId: 0x0403, productId: 0x6001 }, // FT232R
        { vendorId: 0x0403, productId: 0x6010 }, // FT2232
        { vendorId: 0x0403, productId: 0x6014 }, // FT232H
        { vendorId: 0x0403, productId: 0x6015 }, // FT230X / FT231X
        { vendorId: 0x0403 },
        // Prolific PL2303
        { vendorId: 0x067B, productId: 0x2303 }, // PL2303HX / TA
        { vendorId: 0x067B, productId: 0x23A3 }, // PL2303GC
        { vendorId: 0x067B, productId: 0x23B3 }, // PL2303GB
        { vendorId: 0x067B, productId: 0x23C3 }, // PL2303GT
        { vendorId: 0x067B },
        // Espressif Native USB (ESP32-S2 / ESP32-S3 / ESP32-C3 / ESP32-C6)
        { vendorId: 0x303A, productId: 0x1001 }, // USB Serial/JTAG
        { vendorId: 0x303A, productId: 0x0002 }, // ESP32-S2 CDC
        { vendorId: 0x303A },
        // Generic USB CDC-ACM Class
        { classCode: 0x02 },
        { classCode: 0x0A }
    ];

    function detectDriverKind(vid, pid, device) {
        if (vid === 0x1A86) {
            if (pid === 0x7523 || pid === 0x5523 || pid === 0xE523) return 'ch340';
            // CH342 / CH343 / CH9102 expose CDC-ACM interfaces (with WCH extensions)
            return 'cdc_wch';
        }
        if (vid === 0x10C4) return 'cp210x';
        if (vid === 0x0403) return 'ftdi';
        if (vid === 0x067B) return 'pl2303';
        if (vid === 0x303A) return 'cdc';
        if (device && device.configuration) {
            for (const iface of device.configuration.interfaces) {
                for (const alt of iface.alternates) {
                    if (alt.interfaceClass === 0x02 || alt.interfaceClass === 0x0A) return 'cdc';
                }
            }
        }
        return 'cdc';
    }

    // ========================================================================
    // Exact Chip-Level Baudrate & Modem Control Signal Calculations
    // ========================================================================

    /**
     * Compute CH340/CH341 12MHz prescaler & divisor words for vendor request 0x9A (reg 0x1312 / 0x0F2C).
     * Reference: Linux kernel drivers/usb/serial/ch341.c `ch341_set_baudrate_lcr`.
     */
    function calcCh340BaudWords(baudRate) {
        const CH341_BAUDBASE_FACTOR = 1532620800;
        const CH341_BAUDBASE_DIVMAX = 3;
        let baud = Math.max(300, Math.min(2000000, Number(baudRate) || 115200));
        let factor = Math.floor(CH341_BAUDBASE_FACTOR / baud);
        let divisor = CH341_BAUDBASE_DIVMAX;
        while (factor > 0xFFF0 && divisor > 0) {
            factor >>= 3;
            divisor--;
        }
        if (factor > 0xFFF0) factor = 0xFFF0;
        factor = 0x10000 - factor;
        // Bit 7 (0x0080) enables TX/RX baud generator on CH340G/CH340C/CH341
        const a = ((factor & 0xFF00) | divisor | 0x0080) & 0xFFFF;
        const b = (factor & 0x00FF) & 0xFFFF;
        return { a, b };
    }

    /**
     * Compute FTDI FT232R/FT230X 3MHz fractional baudrate divisor (request 0x03).
     * Sub-integer fractions encoded in bits [15:14] + index bit 0.
     */
    function calcFtdiBaudDivisor(baudRate) {
        const baud = Math.max(300, Math.min(3000000, Number(baudRate) || 115200));
        if (baud >= 2500000) return { value: 0, index: 0 }; // 3M
        if (baud >= 1750000) return { value: 1, index: 0 }; // 2M
        const subCode = [0, 3, 2, 4, 1, 5, 6, 7]; // eighths -> FTDI 3-bit code
        const div8 = Math.round((3000000 * 8) / baud);
        const base = div8 >> 3;
        const frac = subCode[div8 & 0x07];
        const value = (base | ((frac & 0x03) << 14)) & 0xFFFF;
        const index = (frac >> 2) & 0x01;
        return { value, index };
    }

    /**
     * Strip FTDI's mandatory 2-byte modem status header (`[modemStatus, lineStatus]`)
     * prepended at the start of every maxPacketSize USB bulk-IN packet.
     */
    function stripFtdiStatusBytes(rawU8, maxPacketSize) {
        const pktSz = maxPacketSize || 64;
        if (!rawU8 || rawU8.length <= 2) return new Uint8Array(0);
        let outLen = 0;
        for (let off = 0; off < rawU8.length; off += pktSz) {
            const chunkLen = Math.min(pktSz, rawU8.length - off);
            if (chunkLen > 2) outLen += (chunkLen - 2);
        }
        if (outLen === 0) return new Uint8Array(0);
        const out = new Uint8Array(outLen);
        let dst = 0;
        for (let off = 0; off < rawU8.length; off += pktSz) {
            const chunkLen = Math.min(pktSz, rawU8.length - off);
            if (chunkLen > 2) {
                out.set(rawU8.subarray(off + 2, off + chunkLen), dst);
                dst += (chunkLen - 2);
            }
        }
        return out;
    }

    // ========================================================================
    // WebUSB SerialPort Polyfill Implementation (Compatible with esptool-js!)
    // ========================================================================
    class WebUsbSerialPort {
        constructor(usbDevice) {
            this.device_ = usbDevice;
            this.driverKind_ = detectDriverKind(usbDevice.vendorId, usbDevice.productId, usbDevice);
            this.controlIface_ = 0;
            this.dataIface_ = 0;
            this.epIn_ = null;
            this.epOut_ = null;
            this.epInPacketSize_ = 64;
            this.epOutPacketSize_ = 64;
            this.dtr_ = false;
            this.rts_ = false;
            this.baudRate_ = 115200;
            this.isOpen_ = false;
            this.closing_ = false;
            this.readable = null;
            this.writable = null;
        }

        getInfo() {
            return {
                usbVendorId: this.device_.vendorId,
                usbProductId: this.device_.productId,
                transport: 'webusb',
                driverKind: this.driverKind_,
                productName: this.device_.productName || ''
            };
        }

        discoverEndpoints_() {
            const cfg = this.device_.configuration;
            if (!cfg) throw new Error('USB device has no active configuration');
            let ctrlIf = null;
            let bestIn = null;
            let bestOut = null;
            let dataIf = null;

            for (const iface of cfg.interfaces) {
                for (const alt of iface.alternates) {
                    if (alt.interfaceClass === 0x02 && ctrlIf === null) {
                        ctrlIf = iface.interfaceNumber;
                    }
                    let localIn = null;
                    let localOut = null;
                    for (const ep of alt.endpoints) {
                        if (ep.type === 'bulk') {
                            if (ep.direction === 'in' && !localIn) localIn = ep;
                            if (ep.direction === 'out' && !localOut) localOut = ep;
                        }
                    }
                    if (localIn && localOut) {
                        dataIf = iface.interfaceNumber;
                        bestIn = localIn;
                        bestOut = localOut;
                        if (alt.interfaceClass === 0x0A || alt.interfaceClass === 0xFF) break;
                    }
                }
                if (bestIn && bestOut) break;
            }

            if (!bestIn || !bestOut) {
                throw new Error('Không tìm thấy Bulk IN/OUT endpoint trên cáp USB này.');
            }
            this.dataIface_ = dataIf;
            this.controlIface_ = ctrlIf !== null ? ctrlIf : dataIf;
            this.epIn_ = bestIn.endpointNumber;
            this.epOut_ = bestOut.endpointNumber;
            this.epInPacketSize_ = bestIn.packetSize || 64;
            this.epOutPacketSize_ = bestOut.packetSize || 64;
        }

        async open(options = {}) {
            const nextBaud = Number(options.baudRate || options.baudrate) || 115200;

            // In-place baudrate switch when already open (prevents CH340 DTR/RTS reset glitches!)
            if (this.isOpen_ && this.device_.opened) {
                this.baudRate_ = nextBaud;
                await this.configureBaudAndLine_(nextBaud);
                return;
            }

            if (!this.device_.opened) {
                await this.device_.open();
            }
            if (!this.device_.configuration) {
                await this.device_.selectConfiguration(1);
            }
            this.driverKind_ = detectDriverKind(this.device_.vendorId, this.device_.productId, this.device_);
            this.discoverEndpoints_();

            await this.device_.claimInterface(this.dataIface_);
            if (this.controlIface_ !== this.dataIface_) {
                try { await this.device_.claimInterface(this.controlIface_); } catch (_) {}
            }

            this.baudRate_ = nextBaud;
            await this.initChipHardware_(nextBaud);

            this.closing_ = false;
            this.isOpen_ = true;
            this.setupStreams_();
        }

        async initChipHardware_(baudRate) {
            if (this.driverKind_ === 'ch340') {
                // CH340 / CH341 init sequence (0x5F read ver -> 0xA1 init -> baud -> LCR 8N1)
                try {
                    await this.device_.controlTransferIn({
                        requestType: 'vendor', recipient: 'device',
                        request: 0x5F, value: 0, index: 0
                    }, 2);
                } catch (_) {}
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0xA1, value: 0, index: 0
                });
                await this.configureBaudAndLine_(baudRate);
                await this.applyModemSignals_();
                return;
            }

            if (this.driverKind_ === 'cp210x') {
                // Enable UART (IFC_ENABLE = 0x00, value = 1)
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'interface',
                    request: 0x00, value: 0x0001, index: this.controlIface_
                });
                // 8N1: SET_LINE_CTL = 0x03, value = 0x0800 (8 data bits, no parity, 1 stop bit)
                try {
                    await this.device_.controlTransferOut({
                        requestType: 'vendor', recipient: 'interface',
                        request: 0x03, value: 0x0800, index: this.controlIface_
                    });
                } catch (_) {}
                await this.configureBaudAndLine_(baudRate);
                await this.applyModemSignals_();
                return;
            }

            if (this.driverKind_ === 'ftdi') {
                // FTDI SIO_RESET (0x00), SIO_SET_DATA 8N1 (0x04, value=8), no flow control (0x02, value=0)
                const idx = this.controlIface_ + 1;
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x00, value: 0, index: idx
                });
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x04, value: 0x0008, index: idx
                });
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x02, value: 0x0000, index: idx
                });
                await this.configureBaudAndLine_(baudRate);
                await this.applyModemSignals_();
                return;
            }

            // PL2303 / CDC-ACM / CH343 / CH9102 / ESP32-S3 Native USB
            await this.configureBaudAndLine_(baudRate);
            await this.applyModemSignals_();
        }

        async configureBaudAndLine_(baudRate) {
            if (this.driverKind_ === 'ch340') {
                const { a, b } = calcCh340BaudWords(baudRate);
                // Write divisor registers 0x1312 and 0x0F2C, plus LCR 0x2518 = 0x00C3 (8N1, RX+TX enable)
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x9A, value: 0x1312, index: a
                });
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x9A, value: 0x0F2C, index: b
                });
                try {
                    await this.device_.controlTransferOut({
                        requestType: 'vendor', recipient: 'device',
                        request: 0x9A, value: 0x2518, index: 0x00C3
                    });
                } catch (_) {}
                return;
            }

            if (this.driverKind_ === 'cp210x') {
                // SET_BAUDRATE = 0x1E (4-byte little-endian uint32)
                const buf = new ArrayBuffer(4);
                new DataView(buf).setUint32(0, baudRate, true);
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'interface',
                    request: 0x1E, value: 0, index: this.controlIface_
                }, buf);
                return;
            }

            if (this.driverKind_ === 'ftdi') {
                const { value, index } = calcFtdiBaudDivisor(baudRate);
                const fullIdx = ((this.controlIface_ + 1) & 0xFF) | ((index & 0xFF) << 8);
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x03, value, index: fullIdx
                });
                return;
            }

            // Standard CDC-ACM SET_LINE_CODING (0x20): [dwDTERate(4B LE), bCharFormat(0=1stop), bParityType(0=None), bDataBits(8)]
            const lineCoding = new Uint8Array(7);
            new DataView(lineCoding.buffer).setUint32(0, baudRate, true);
            lineCoding[4] = 0; // 1 stop bit
            lineCoding[5] = 0; // no parity
            lineCoding[6] = 8; // 8 data bits
            try {
                await this.device_.controlTransferOut({
                    requestType: 'class', recipient: 'interface',
                    request: 0x20, value: 0, index: this.controlIface_
                }, lineCoding);
            } catch (_) {
                // Some single-interface CDC bridges expect recipient='device' or dataIface_
                try {
                    await this.device_.controlTransferOut({
                        requestType: 'class', recipient: 'interface',
                        request: 0x20, value: 0, index: this.dataIface_
                    }, lineCoding);
                } catch (_e2) {}
            }
        }

        async setSignals(signals = {}) {
            if (typeof signals.dataTerminalReady === 'boolean') this.dtr_ = signals.dataTerminalReady;
            if (typeof signals.dtr === 'boolean') this.dtr_ = signals.dtr;
            if (typeof signals.requestToSend === 'boolean') this.rts_ = signals.requestToSend;
            if (typeof signals.rts === 'boolean') this.rts_ = signals.rts;
            if (!this.device_ || !this.device_.opened) return;
            await this.applyModemSignals_();
        }

        async applyModemSignals_() {
            const dtr = !!this.dtr_;
            const rts = !!this.rts_;

            if (this.driverKind_ === 'ch340') {
                // CH340 active-low modem lines: bit 5 = DTR (0x20), bit 6 = RTS (0x40), request 0xA4
                const mask = ~((dtr ? (1 << 5) : 0) | (rts ? (1 << 6) : 0)) & 0xFF;
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0xA4, value: mask, index: 0
                });
                return;
            }

            if (this.driverKind_ === 'cp210x') {
                // CP210x SET_MHS (0x07): bit0=DTR, bit1=RTS, bit8=update_DTR, bit9=update_RTS
                const val = (dtr ? 0x0001 : 0) | (rts ? 0x0002 : 0) | 0x0300;
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'interface',
                    request: 0x07, value: val, index: this.controlIface_
                });
                return;
            }

            if (this.driverKind_ === 'ftdi') {
                // FTDI SIO_MODEM_CTRL (0x01): bit0=DTR, bit1=RTS, bit8=DTR_mask, bit9=RTS_mask
                const val = (dtr ? 0x0001 : 0) | (rts ? 0x0002 : 0) | 0x0100 | 0x0200;
                await this.device_.controlTransferOut({
                    requestType: 'vendor', recipient: 'device',
                    request: 0x01, value: val, index: this.controlIface_ + 1
                });
                return;
            }

            // CDC-ACM SET_CONTROL_LINE_STATE (0x22): bit0=DTR, bit1=RTS
            const val = (dtr ? 0x01 : 0) | (rts ? 0x02 : 0);
            try {
                await this.device_.controlTransferOut({
                    requestType: 'class', recipient: 'interface',
                    request: 0x22, value: val, index: this.controlIface_
                });
            } catch (_) {
                if (this.driverKind_ === 'cdc_wch') {
                    // Fallback WCH CH343 vendor control line command if CDC control rejected
                    const mask = ~((dtr ? (1 << 5) : 0) | (rts ? (1 << 6) : 0)) & 0xFF;
                    try {
                        await this.device_.controlTransferOut({
                            requestType: 'vendor', recipient: 'interface',
                            request: 0xA4, value: mask, index: this.controlIface_
                        });
                    } catch (_e2) {}
                }
            }
        }

        setupStreams_() {
            const self = this;
            const readSize = Math.max(512, this.epInPacketSize_ * 8);

            this.readable = new ReadableStream({
                async pull(controller) {
                    while (self.isOpen_ && !self.closing_ && self.device_.opened) {
                        try {
                            const res = await self.device_.transferIn(self.epIn_, readSize);
                            if (self.closing_ || !self.isOpen_) {
                                try { controller.close(); } catch (_) {}
                                return;
                            }
                            if (res && res.status === 'stall') {
                                try { await self.device_.clearHalt('in', self.epIn_); } catch (_) {}
                                continue;
                            }
                            if (res && res.data && res.data.byteLength > 0) {
                                let bytes = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
                                if (self.driverKind_ === 'ftdi') {
                                    bytes = stripFtdiStatusBytes(bytes, self.epInPacketSize_);
                                    if (bytes.length === 0) continue;
                                }
                                controller.enqueue(new Uint8Array(bytes));
                                return;
                            }
                        } catch (err) {
                            if (self.closing_ || !self.isOpen_) {
                                try { controller.close(); } catch (_) {}
                                return;
                            }
                            // Transient timeout/babble on Android OTG: brief pause before retry
                            const msg = String(err && err.message || err || '');
                            if (/disconnected|not open|device unavailable/i.test(msg)) {
                                self.isOpen_ = false;
                                controller.error(err);
                                return;
                            }
                            await new Promise(r => setTimeout(r, 12));
                        }
                    }
                    try { controller.close(); } catch (_) {}
                },
                cancel() {
                    // Reader cancelled (e.g. esptool-js switching between flash & monitor)
                }
            });

            this.writable = new WritableStream({
                async write(chunk) {
                    if (!self.isOpen_ || !self.device_.opened) {
                        throw new Error('USB Serial port is closed');
                    }
                    const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
                    // Chunk writes cleanly for Android OTG USB host controllers (max 4096B per transferOut)
                    const MAX_TX = 4096;
                    for (let off = 0; off < data.length; off += MAX_TX) {
                        const slice = data.subarray(off, Math.min(data.length, off + MAX_TX));
                        const res = await self.device_.transferOut(self.epOut_, slice);
                        if (res && res.status === 'stall') {
                            await self.device_.clearHalt('out', self.epOut_);
                        }
                    }
                }
            });
        }

        async close() {
            this.closing_ = true;
            this.isOpen_ = false;
            this.readable = null;
            this.writable = null;
            if (this.device_ && this.device_.opened) {
                try { await this.device_.releaseInterface(this.dataIface_); } catch (_) {}
                if (this.controlIface_ !== this.dataIface_) {
                    try { await this.device_.releaseInterface(this.controlIface_); } catch (_) {}
                }
                try { await this.device_.close(); } catch (_) {}
            }
        }
    }

    // ========================================================================
    // WebBLE SerialPort Polyfill (For iOS Bluefy Browser & Android BLE Bridge)
    // ========================================================================
    const BLE_PROFILES = [
        // 1. Navis BLE-Flasher Pro Bridge (supports remote Baudrate + DTR/RTS Bootloader Pulse!)
        {
            name: 'Navis BLE Flasher',
            service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
            txChar: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', // Phone -> ESP UART
            rxChar: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', // ESP UART -> Phone (Notify)
            ctrlChar: '6e400004-b5a3-f393-e0a9-e50e24dcca9e' // Optional JSON/Binary Baud + DTR/RTS
        },
        // 2. HM-10 / JDY-23 / CC2541 BLE-to-UART module (0xFFE0 / 0xFFE1)
        {
            name: 'BLE UART (FFE0)',
            service: 0xFFE0,
            txChar: 0xFFE1,
            rxChar: 0xFFE1,
            ctrlChar: null
        }
    ];

    class WebBleSerialPort {
        constructor(bleDevice) {
            this.bleDevice_ = bleDevice;
            this.server_ = null;
            this.txChar_ = null;
            this.rxChar_ = null;
            this.ctrlChar_ = null;
            this.isOpen_ = false;
            this.dtr_ = false;
            this.rts_ = false;
            this.rxQueue_ = [];
            this.rxWaiter_ = null;
            this.readable = null;
            this.writable = null;
            this.mtuChunk_ = 180;
        }

        getInfo() {
            return {
                usbVendorId: 0xB1E0,
                usbProductId: 0x0001,
                transport: 'webble',
                driverKind: 'ble_uart',
                productName: (this.bleDevice_ && this.bleDevice_.name) || 'BLE UART Bridge'
            };
        }

        async open(options = {}) {
            const baud = Number(options.baudRate || options.baudrate) || 115200;
            if (this.isOpen_ && this.server_ && this.server_.connected) {
                await this.sendCtrl_({ cmd: 'baud', value: baud });
                return;
            }
            this.server_ = await this.bleDevice_.gatt.connect();
            let matched = false;
            for (const prof of BLE_PROFILES) {
                try {
                    const svc = await this.server_.getPrimaryService(prof.service);
                    this.txChar_ = await svc.getCharacteristic(prof.txChar);
                    this.rxChar_ = prof.rxChar === prof.txChar ? this.txChar_ : await svc.getCharacteristic(prof.rxChar);
                    if (prof.ctrlChar) {
                        try { this.ctrlChar_ = await svc.getCharacteristic(prof.ctrlChar); } catch (_) { this.ctrlChar_ = null; }
                    }
                    matched = true;
                    break;
                } catch (_) {}
            }
            if (!matched) {
                throw new Error('Thiết bị BLE không hỗ trợ dịch vụ UART (NUS 6E400001 hoặc FFE0).');
            }

            this.rxQueue_ = [];
            await this.rxChar_.startNotifications();
            this.rxChar_.addEventListener('characteristicvaluechanged', (ev) => {
                const dv = ev.target.value;
                if (!dv || dv.byteLength === 0) return;
                const copy = new Uint8Array(dv.byteLength);
                copy.set(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
                if (this.rxWaiter_) {
                    const resolve = this.rxWaiter_;
                    this.rxWaiter_ = null;
                    resolve(copy);
                } else {
                    this.rxQueue_.push(copy);
                }
            });

            await this.sendCtrl_({ cmd: 'baud', value: baud });
            this.isOpen_ = true;
            const self = this;

            this.readable = new ReadableStream({
                async pull(controller) {
                    if (!self.isOpen_) { try { controller.close(); } catch (_) {} return; }
                    if (self.rxQueue_.length > 0) {
                        controller.enqueue(self.rxQueue_.shift());
                        return;
                    }
                    const chunk = await new Promise((resolve) => {
                        self.rxWaiter_ = resolve;
                    });
                    if (!chunk || !self.isOpen_) {
                        try { controller.close(); } catch (_) {}
                        return;
                    }
                    controller.enqueue(chunk);
                }
            });

            this.writable = new WritableStream({
                async write(chunk) {
                    const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
                    for (let off = 0; off < data.length; off += self.mtuChunk_) {
                        const slice = data.subarray(off, Math.min(data.length, off + self.mtuChunk_));
                        if (self.txChar_.properties && self.txChar_.properties.writeWithoutResponse) {
                            await self.txChar_.writeValueWithoutResponse(slice);
                        } else {
                            await self.txChar_.writeValue(slice);
                        }
                    }
                }
            });
        }

        async sendCtrl_(obj) {
            if (!this.ctrlChar_) return;
            try {
                const bytes = new TextEncoder().encode(JSON.stringify(obj));
                await this.ctrlChar_.writeValue(bytes);
            } catch (_) {}
        }

        async setSignals(signals = {}) {
            if (typeof signals.dataTerminalReady === 'boolean') this.dtr_ = signals.dataTerminalReady;
            if (typeof signals.dtr === 'boolean') this.dtr_ = signals.dtr;
            if (typeof signals.requestToSend === 'boolean') this.rts_ = signals.requestToSend;
            if (typeof signals.rts === 'boolean') this.rts_ = signals.rts;
            await this.sendCtrl_({ cmd: 'signals', dtr: this.dtr_ ? 1 : 0, rts: this.rts_ ? 1 : 0 });
        }

        async close() {
            this.isOpen_ = false;
            if (this.rxWaiter_) {
                const r = this.rxWaiter_;
                this.rxWaiter_ = null;
                r(null);
            }
            try { if (this.rxChar_) await this.rxChar_.stopNotifications(); } catch (_) {}
            try { if (this.server_ && this.server_.connected) this.server_.disconnect(); } catch (_) {}
            this.readable = null;
            this.writable = null;
        }
    }

    // ========================================================================
    // Navis Mobile Serial Manager + Polyfill Installer
    // ========================================================================
    const portCache = new WeakMap();
    const knownBlePorts = [];
    let preferredTransportMode = 'auto'; // 'auto' | 'webserial' | 'webusb' | 'webble'

    function wrapUsbDevice(dev) {
        if (!portCache.has(dev)) portCache.set(dev, new WebUsbSerialPort(dev));
        return portCache.get(dev);
    }

    const polyfillSerial = {
        __isNavisPolyfill: true,
        async getPorts() {
            const list = [];
            if ((preferredTransportMode === 'auto' || preferredTransportMode === 'webusb') && navigator.usb) {
                try {
                    const devs = await navigator.usb.getDevices();
                    for (const d of devs) list.push(wrapUsbDevice(d));
                } catch (_) {}
            }
            for (const bp of knownBlePorts) list.push(bp);
            return list;
        },
        async requestPort(options = {}) {
            const wantBle = preferredTransportMode === 'webble' || options.__transport === 'webble';
            if (wantBle && navigator.bluetooth) {
                const bleDev = await navigator.bluetooth.requestDevice({
                    filters: [
                        { services: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e'] },
                        { services: [0xFFE0] },
                        { namePrefix: 'Navis' },
                        { namePrefix: 'DaiViet' }
                    ],
                    optionalServices: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', 0xFFE0]
                });
                const p = new WebBleSerialPort(bleDev);
                knownBlePorts.push(p);
                return p;
            }
            if (navigator.usb) {
                const filters = (options && Array.isArray(options.filters) && options.filters.length)
                    ? options.filters
                    : USB_DEVICE_FILTERS;
                const usbDev = await navigator.usb.requestDevice({ filters });
                return wrapUsbDevice(usbDev);
            }
            if (navigator.bluetooth) {
                const bleDev = await navigator.bluetooth.requestDevice({
                    acceptAllDevices: true,
                    optionalServices: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', 0xFFE0]
                });
                const p = new WebBleSerialPort(bleDev);
                knownBlePorts.push(p);
                return p;
            }
            throw new Error('Thiết bị/trình duyệt này không có Web Serial, WebUSB hay Web Bluetooth.');
        },
        addEventListener() {},
        removeEventListener() {}
    };

    // Detect platform capabilities accurately
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const hasNativeWebSerial = typeof navigator !== 'undefined' && ('serial' in navigator) && !(navigator.serial && navigator.serial.__isNavisPolyfill);
    const hasWebUsb = typeof navigator !== 'undefined' && ('usb' in navigator);
    const hasWebBle = typeof navigator !== 'undefined' && ('bluetooth' in navigator);

    // Automatically install navigator.serial polyfill on Android Chrome/Edge (WebUSB) & iOS Bluefy (WebBLE)!
    if (typeof navigator !== 'undefined' && !hasNativeWebSerial && (hasWebUsb || hasWebBle)) {
        try {
            Object.defineProperty(navigator, 'serial', {
                get: () => polyfillSerial,
                configurable: true
            });
        } catch (_) {
            try { navigator.serial = polyfillSerial; } catch (_e2) {}
        }
    }

    // ========================================================================
    // Full ESP32 Image Patching (DeviceID + HWPROF + Full-Segment XOR + SHA256)
    // & Full Merged 0x0 Factory Binary Builder (for Blank Boards / iOS Bridge!)
    // ========================================================================

    /**
     * Find the 15-byte `HWPROF:xxxxxxxx` marker slot in FW Pro (.rodata `DV_BIN_HWPROF[16]`),
     * safely skipping `"HWPROF:\0"` literal used by `strncmp(name, "HWPROF:", 7)`!
     */
    function findHwProfSlots(bin) {
        const prefix = [0x48, 0x57, 0x50, 0x52, 0x4F, 0x46, 0x3A]; // "HWPROF:"
        const slots = [];
        const SLOT_LEN = 15;
        for (let i = 0; i <= bin.length - SLOT_LEN; i++) {
            let match = true;
            for (let j = 0; j < 7; j++) {
                if (bin[i + j] !== prefix[j]) { match = false; break; }
            }
            if (!match) continue;
            let validSlot = true;
            for (let k = 7; k < SLOT_LEN; k++) {
                const b = bin[i + k];
                const isAlnum = (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A);
                if (!isAlnum && b !== 0x20 && b !== 0x2D && b !== 0x5F) {
                    validSlot = false;
                    break;
                }
            }
            if (validSlot) {
                let cur = '';
                for (let k = 7; k < SLOT_LEN; k++) cur += String.fromCharCode(bin[i + k]);
                slots.push({ offset: i, currentProfile: cur.trim().toUpperCase() });
                i += SLOT_LEN - 1;
            }
        }
        return slots;
    }

    /**
     * Patch `HWPROF:xxxxxxxx` (15-byte space-padded slot) inside FW Pro `.bin`.
     */
    function patchHwProfInBinary(bin, newProfile) {
        const clean = String(newProfile || '').trim().toUpperCase();
        if (!clean || clean.length > 8) return 0;
        const tag = 'HWPROF:' + clean;
        const slots = findHwProfSlots(bin);
        for (const s of slots) {
            for (let k = 0; k < 15; k++) {
                bin[s.offset + k] = k < tag.length ? tag.charCodeAt(k) : 0x20; // space-pad
            }
        }
        return slots.length;
    }

    /**
     * Recalculate true ESP32 ROM bootloader segment-by-segment XOR checksum (seed 0xEF)
     * AND trailing 32-byte SHA-256 image validation hash!
     * Works after ANY combination of edits (Device ID + HWPROF + DVGPIO1).
     */
    async function recalcFullEsp32Image(bin, subtleCrypto) {
        if (!bin || bin.length < 64 || bin[0] !== 0xE9) {
            throw new Error('Không phải file ESP32 App hợp lệ (magic != 0xE9)');
        }
        const segCount = bin[1];
        const hashAppended = (bin[23] & 0x01) === 1;
        const checksumPos = hashAppended ? (bin.length - 33) : (bin.length - 1);
        if (checksumPos < 32) throw new Error('File ESP32 quá ngắn');

        let xorSum = 0xEF;
        let pos = 24; // 8B esp_image_header_t + 16B esp_image_header_ext
        const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
        for (let s = 0; s < segCount; s++) {
            if (pos + 8 > checksumPos) throw new Error(`Header segment #${s} vượt phạm vi file`);
            const segLen = dv.getUint32(pos + 4, true);
            pos += 8;
            if (pos + segLen > checksumPos) throw new Error(`Dữ liệu segment #${s} vượt phạm vi file`);
            for (let i = 0; i < segLen; i++) {
                xorSum ^= bin[pos + i];
            }
            pos += segLen;
        }
        const prevXor = bin[checksumPos];
        bin[checksumPos] = xorSum & 0xFF;

        if (hashAppended) {
            const shaStart = checksumPos + 1;
            const cryptoApi = subtleCrypto || (global.crypto && global.crypto.subtle);
            if (!cryptoApi) throw new Error('WebCrypto SHA-256 không khả dụng');
            const digest = await cryptoApi.digest('SHA-256', bin.subarray(0, shaStart));
            bin.set(new Uint8Array(digest), shaStart);
        }
        return { prevXor, newXor: bin[checksumPos], checksumPos, hashAppended };
    }

    /**
     * Build a single merged 0x0000 Factory Binary (`0xFF`-filled gaps) combining:
     *   - 0x001000: bootloader.bin
     *   - 0x008000: partition-table.bin (or partition-table-2x15m.bin)
     *   - 0x00D000: ota_data_initial.bin
     *   - 0x010000: patched DaiVietIoT.bin
     * Ideal for flashing 100% blank ESP32 boards in 1 file (e.g. via iPhone Pocket Cable-Bridge or factory programmers)!
     */
    function buildMergedFactoryBin(parts) {
        // parts: [{ address: number, data: Uint8Array }, ...]
        let maxEnd = 0;
        for (const p of parts) {
            if (p && p.data) maxEnd = Math.max(maxEnd, p.address + p.data.length);
        }
        const merged = new Uint8Array(maxEnd);
        merged.fill(0xFF);
        for (const p of parts) {
            if (p && p.data) merged.set(p.data, p.address);
        }
        return merged;
    }

    global.NavisMobileSerial = {
        version: '1.0.0',
        isAndroid,
        isIOS,
        hasNativeWebSerial,
        hasWebUsb,
        hasWebBle,
        canDirectFlashInBrowser: hasNativeWebSerial || hasWebUsb || hasWebBle,
        get capabilities() {
            return {
                isAndroid,
                isIOS,
                hasNativeWebSerial,
                hasWebUsb,
                hasWebBle,
                activeMode: hasNativeWebSerial
                    ? 'webserial'
                    : (preferredTransportMode === 'webble' && hasWebBle
                        ? 'webble'
                        : (hasWebUsb ? 'webusb' : (hasWebBle ? 'webble' : 'ios_bridge')))
            };
        },
        setTransportMode(mode) {
            preferredTransportMode = mode || 'auto';
        },
        getTransportMode() {
            return preferredTransportMode;
        },
        USB_DEVICE_FILTERS,
        WebUsbSerialPort,
        WebBleSerialPort,
        calcCh340BaudWords,
        calcFtdiBaudDivisor,
        stripFtdiStatusBytes,
        findHwProfSlots,
        patchHwProfInBinary,
        recalcFullEsp32Image,
        buildMergedFactoryBin
    };
})(typeof window !== 'undefined' ? window : globalThis);
