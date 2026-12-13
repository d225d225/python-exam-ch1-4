// 在背景執行學生的 Python 程式（Pyodide），避免無窮迴圈卡住整個網頁
importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');

const HARNESS = `
import sys, io, traceback

class _LimitedOut(io.StringIO):
    def write(self, s):
        if self.tell() > 200000:
            raise RuntimeError('輸出太多（可能是無窮迴圈）')
        return super().write(s)

def __run(code, inp):
    lines = iter(inp.split('\\n')) if inp else iter([])
    def _input(prompt=''):
        try:
            return next(lines)
        except StopIteration:
            raise EOFError('沒有更多輸入資料（input() 呼叫次數比題目給的輸入行數多）')
    buf = _LimitedOut()
    old = sys.stdout
    sys.stdout = buf
    err = ''
    try:
        exec(compile(code, '<你的程式>', 'exec'), {'__name__': '__main__', 'input': _input})
    except SystemExit:
        pass
    except BaseException as e:
        tb = e.__traceback__
        while tb is not None and tb.tb_frame.f_code.co_filename != '<你的程式>':
            tb = tb.tb_next
        err = ''.join(traceback.format_exception(type(e), e, tb))
    finally:
        sys.stdout = old
    return [buf.getvalue(), err]
`;

let py = null;
const ready = (async () => {
  py = await loadPyodide();
  py.runPython(HARNESS);
  postMessage({ type: 'ready' });
})().catch(e => postMessage({ type: 'fatal', msg: String(e) }));

onmessage = async (e) => {
  await ready;
  const { id, code, input } = e.data;
  try {
    const r = py.globals.get('__run')(code, input);
    const [out, err] = r.toJs();
    r.destroy();
    postMessage({ type: 'result', id, out, err });
  } catch (ex) {
    postMessage({ type: 'result', id, out: '', err: String(ex) });
  }
};
