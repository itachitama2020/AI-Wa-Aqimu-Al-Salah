"""Check the actual universal APK before publishing the common update link."""
import struct
import sys
import zipfile

machines = {"arm64-v8a": 183, "armeabi-v7a": 40, "x86": 3, "x86_64": 62}
required = {"libtilawa.so", "libonnxruntime.so", "libonnxruntime4j_jni.so"}
with zipfile.ZipFile(sys.argv[1]) as apk:
    if len(sys.argv) == 3:
        abi = sys.argv[2]
        machines = {abi: machines[abi]}
        assert {name.split("/")[1] for name in apk.namelist() if name.startswith("lib/")} == {abi}
    for abi, machine in machines.items():
        for name in required:
            path = f"lib/{abi}/{name}"
            data = apk.read(path)
            is64 = abi in {"arm64-v8a", "x86_64"}
            assert data[:4] == b"\x7fELF" and data[4] == (2 if is64 else 1), path
            assert struct.unpack_from("<H", data, 18)[0] == machine, path
            fmt = "<Q" if is64 else "<I"
            header = struct.unpack_from(fmt, data, 32 if is64 else 28)[0]
            step, count = struct.unpack_from("<HH", data, 54 if is64 else 42)
            loads = [pos for pos in range(header, header + count * step, step)
                     if struct.unpack_from("<I", data, pos)[0] == 1]
            assert loads and all(struct.unpack_from(fmt, data, pos + (48 if is64 else 28))[0] >= 16384
                                 for pos in loads), path
        print("PASS", abi, "native libraries and 16 KiB ELF alignment")
