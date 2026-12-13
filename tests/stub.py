"""A stub of the GenLayer runtime, enough to run contracts/proof-bounty.py in plain Python.

GitHub is served from memory, or from the real API when live=True (reads only). The model is a function the test
supplies, so each validator in a round can be given its own answer.
"""

import json
import os
import subprocess
import types

HERE = os.path.dirname(os.path.abspath(__file__))
CONTRACT = os.path.join(HERE, "..", "contracts", "proof-bounty.py")


class _Store:
    def __init__(self, kind): self.kind = kind
    def __class_getitem__(cls, item): return cls("map" if isinstance(item, tuple) else "list")
    def make(self): return {} if self.kind == "map" else []


class _Address:
    def __init__(self, h): self.as_hex = str(h)


class _Return:
    def __init__(self, calldata): self.calldata = calldata


class RoundFailed(Exception):
    pass


class _Res:
    def __init__(self, status, body): self.status, self.body = status, body


def _curl(url, headers=None):
    cmd = ["curl", "-s", "-m", "60", "-w", "\n%{http_code}"]
    token = os.environ.get("GITHUB_TOKEN", "")
    if token and url.startswith("https://api.github.com/"):
        cmd += ["-H", "Authorization: Bearer " + token]
    for k, v in (headers or {}).items():
        cmd += ["-H", k + ": " + v]
    out = subprocess.run(cmd + [url], capture_output=True).stdout
    raw, _, code = out.rpartition(b"\n")
    return _Res(int(code or 0), raw)


class Web:
    def __init__(self, live=False):
        self.live = live
        self.pages = {}      # exact url -> (status, doc)
        self.calls = []

    def get(self, url, headers=None):
        self.calls.append(url)
        if self.live:
            return _curl(url, headers)
        if url in self.pages:
            status, doc = self.pages[url]
            return _Res(status, json.dumps(doc).encode())
        return _Res(404, b'{"message":"Not Found"}')


class Runtime:
    def __init__(self, live=False):
        self.web = Web(live)
        self.sender = "0x" + "11" * 20
        self.value = 0
        self.transfers = []          # (to, value, on)
        self.prompts = []
        self.models = [lambda p: '{"verdict": "PROVES"}']    # leader's model, then each validator's
        self.validators = 1
        self._turn = 0
        self.clock = 1797170000      # 2026-12-13 13:53 UTC
        self.boom = False            # leader's model raises

    def model(self, prompt):
        self.prompts.append(prompt)
        fn = self.models[min(self._turn, len(self.models) - 1)]
        return fn(prompt)


def load(rt: Runtime):
    gl = types.ModuleType("genlayer")

    class _Write:
        def __call__(self, f): return f
        def payable(self, f): return f

    gl.public = types.SimpleNamespace(write=_Write(), view=lambda f: f)
    gl.message = types.SimpleNamespace()
    type(gl.message)  # namespace mutated per call
    gl.storage = types.SimpleNamespace(TreeMap=_Store, DynArray=_Store)
    gl.contract = types.SimpleNamespace(Contract=object)
    gl.Address = _Address
    gl.u256 = int

    def exec_prompt(prompt):
        if rt.boom and rt._turn == 0:
            raise RuntimeError("model down")
        return rt.model(prompt)

    gl.nondet = types.SimpleNamespace(web=rt.web, exec_prompt=exec_prompt)

    def run_nondet(lead, agree):
        rt._turn = 0
        leader = lead()
        for v in range(rt.validators):
            rt._turn = v + 1
            if not agree(_Return(leader)):
                raise RoundFailed("validator %d disagreed" % (v + 1))
        rt._turn = 0
        return leader

    gl.vm = types.SimpleNamespace(run_nondet=run_nondet, Return=_Return)

    class _Proxy:
        def __init__(self, addr): self.addr = addr

        def emit_transfer(self, value, on="finalized"):
            rt.transfers.append((self.addr.as_hex.lower(), int(value), on))

    # The real SDK has no gl.get_contract_at; an EOA is paid through an EVM interface, as in faucet.py.
    gl.evm = types.SimpleNamespace(contract_interface=lambda cls: _Proxy)

    import sys
    sys.modules["genlayer"] = gl
    mod = types.ModuleType("proofbounty")
    src = open(CONTRACT, encoding="utf-8").read()
    exec(compile(src, CONTRACT, "exec"), mod.__dict__)

    real_now = mod._now
    mod._now = lambda: rt.clock
    mod._real_now = real_now
    mod.gl = gl
    return mod


def fresh(mod):
    c = mod.ProofBounty.__new__(mod.ProofBounty)
    for name, kind in mod.ProofBounty.__annotations__.items():
        setattr(c, name, kind.make())
    c.__init__()
    return c


def as_(mod, rt, sender, value=0):
    rt.sender, rt.value = sender, value
    mod.gl.message.sender_address = _Address(sender)
    mod.gl.message.value = value
