import CoreBluetooth
import Foundation

/// Direkte Bluetooth-Verbindung: Die Anzeige (iPad) macht sich sichtbar, die Kamera (iPhone) sucht sie.
/// Nachrichten sind JSON-Zeilen, die in kleine Bluetooth-Pakete zerlegt werden.
final class BluetoothLink: NSObject {
    var onStatus: ((String) -> Void)?
    var onMessage: ((String) -> Void)?

    private let serviceID = CBUUID(string: "6D1F0A10-5C0E-4B7A-9A53-DA27C0DE0001")
    private let upID = CBUUID(string: "6D1F0A10-5C0E-4B7A-9A53-DA27C0DE0002")     // Kamera -> Anzeige
    private let downID = CBUUID(string: "6D1F0A10-5C0E-4B7A-9A53-DA27C0DE0003")   // Anzeige -> Kamera

    private var role = ""
    private var connected = false
    private var inbox = Data()
    private var outbox: [Data] = []

    // Anzeige
    private var peripheralManager: CBPeripheralManager?
    private var downCharacteristic: CBMutableCharacteristic?
    private var subscriber: CBCentral?

    // Kamera
    private var centralManager: CBCentralManager?
    private var display: CBPeripheral?
    private var upCharacteristic: CBCharacteristic?
    private var writing = false

    func start(role newRole: String) {
        if newRole == role {
            report()
            return
        }
        stop()
        role = newRole
        if role == "anzeige" {
            peripheralManager = CBPeripheralManager(delegate: self, queue: .main)
        } else if role == "kamera" {
            centralManager = CBCentralManager(delegate: self, queue: .main)
        }
    }

    func send(_ text: String) {
        guard connected, var data = text.data(using: .utf8) else { return }
        data.append(10)
        let size = max(20, packetSize())
        var start = 0
        while start < data.count {
            let end = min(start + size, data.count)
            outbox.append(data.subdata(in: start..<end))
            start = end
        }
        pump()
    }

    private func packetSize() -> Int {
        if let subscriber = subscriber { return min(500, subscriber.maximumUpdateValueLength) }
        if let display = display { return min(500, display.maximumWriteValueLength(for: .withoutResponse)) }
        return 20
    }

    private func pump() {
        if role == "anzeige" {
            guard let manager = peripheralManager, let characteristic = downCharacteristic, let target = subscriber else { return }
            while let packet = outbox.first {
                // false: Warteschlange voll, iOS meldet sich über peripheralManagerIsReady
                if !manager.updateValue(packet, for: characteristic, onSubscribedCentrals: [target]) { return }
                outbox.removeFirst()
            }
        } else {
            guard !writing, let packet = outbox.first, let display = display, let characteristic = upCharacteristic else { return }
            writing = true
            display.writeValue(packet, for: characteristic, type: .withResponse)
        }
    }

    private func receive(_ data: Data) {
        inbox.append(data)
        while let index = inbox.firstIndex(of: 10) {
            let line = inbox.subdata(in: inbox.startIndex..<index)
            inbox = Data(inbox.suffix(from: inbox.index(after: index)))
            if let text = String(data: line, encoding: .utf8), !text.isEmpty { onMessage?(text) }
        }
    }

    private func setConnected(_ value: Bool) {
        connected = value
        inbox = Data()
        outbox = []
        writing = false
        report()
    }

    private func report() {
        let state = peripheralManager?.state ?? centralManager?.state
        switch state {
        case .some(.poweredOff): onStatus?("aus")
        case .some(.unauthorized): onStatus?("verboten")
        case .some(.unsupported): onStatus?("fehlt")
        default: onStatus?(connected ? "verbunden" : "sucht")
        }
    }

    private func stop() {
        if let display = display { centralManager?.cancelPeripheralConnection(display) }
        centralManager?.delegate = nil
        if centralManager?.state == .poweredOn { centralManager?.stopScan() }
        centralManager = nil
        display = nil
        upCharacteristic = nil
        if peripheralManager?.state == .poweredOn {
            peripheralManager?.stopAdvertising()
            peripheralManager?.removeAllServices()
        }
        peripheralManager?.delegate = nil
        peripheralManager = nil
        downCharacteristic = nil
        subscriber = nil
        role = ""
        setConnected(false)
    }

    private func scan() {
        guard let manager = centralManager, manager.state == .poweredOn else { return }
        display = nil
        upCharacteristic = nil
        manager.scanForPeripherals(withServices: [serviceID], options: nil)
    }
}

// MARK: - Anzeige (iPad)

extension BluetoothLink: CBPeripheralManagerDelegate {
    func peripheralManagerDidUpdateState(_ manager: CBPeripheralManager) {
        guard manager.state == .poweredOn else {
            subscriber = nil
            setConnected(false)
            return
        }
        let up = CBMutableCharacteristic(type: upID, properties: [.write], value: nil, permissions: [.writeable])
        let down = CBMutableCharacteristic(type: downID, properties: [.notify], value: nil, permissions: [.readable])
        let service = CBMutableService(type: serviceID, primary: true)
        service.characteristics = [up, down]
        downCharacteristic = down
        manager.removeAllServices()
        manager.add(service)
        report()
    }

    func peripheralManager(_ manager: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard error == nil, !manager.isAdvertising else { return }
        manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [serviceID]])
    }

    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
        subscriber = central
        setConnected(true)
    }

    func peripheralManager(_ manager: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
        guard subscriber?.identifier == central.identifier else { return }
        subscriber = nil
        setConnected(false)
    }

    func peripheralManager(_ manager: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        for request in requests {
            if let value = request.value, request.central.identifier == subscriber?.identifier { receive(value) }
        }
        if let first = requests.first { manager.respond(to: first, withResult: .success) }
    }

    func peripheralManagerIsReady(toUpdateSubscribers manager: CBPeripheralManager) { pump() }
}

// MARK: - Kamera (iPhone)

extension BluetoothLink: CBCentralManagerDelegate, CBPeripheralDelegate {
    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        setConnected(false)
        scan()
    }

    func centralManager(_ manager: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard display == nil else { return }
        display = peripheral
        peripheral.delegate = self
        manager.stopScan()
        manager.connect(peripheral, options: nil)
        // Kommt die Verbindung nicht zustande, neu suchen
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self, weak peripheral] in
            guard let self = self, let peripheral = peripheral,
                  self.display === peripheral, !self.connected else { return }
            self.centralManager?.cancelPeripheralConnection(peripheral)
            self.scan()
        }
    }

    func centralManager(_ manager: CBCentralManager, didConnect peripheral: CBPeripheral) {
        peripheral.discoverServices([serviceID])
    }

    func centralManager(_ manager: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        guard display === peripheral else { return }
        scan()
    }

    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard display === peripheral else { return }
        setConnected(false)
        scan()
    }

    func peripheral(_ peripheral: CBPeripheral, didModifyServices invalidatedServices: [CBService]) {
        centralManager?.cancelPeripheralConnection(peripheral)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let service = peripheral.services?.first(where: { $0.uuid == serviceID }) else {
            centralManager?.cancelPeripheralConnection(peripheral)
            return
        }
        peripheral.discoverCharacteristics([upID, downID], for: service)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        upCharacteristic = service.characteristics?.first(where: { $0.uuid == upID })
        if let down = service.characteristics?.first(where: { $0.uuid == downID }) {
            peripheral.setNotifyValue(true, for: down)
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard characteristic.uuid == downID else { return }
        if characteristic.isNotifying, upCharacteristic != nil {
            setConnected(true)
        } else {
            centralManager?.cancelPeripheralConnection(peripheral)
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        if let value = characteristic.value { receive(value) }
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard writing else { return }
        writing = false
        if error != nil {
            // Neu verbinden; danach gleichen beide Geräte den Stand vollständig ab
            centralManager?.cancelPeripheralConnection(peripheral)
            return
        }
        if !outbox.isEmpty { outbox.removeFirst() }
        pump()
    }
}
