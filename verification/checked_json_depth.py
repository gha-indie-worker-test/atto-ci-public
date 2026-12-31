"""Host-side JSON structural preflight; full syntax remains the decoder's job."""
import re

MAX_CONTAINER_DEPTH = 64
_TOKENS = re.compile(r'["\\\[\]{}]')


def check_container_depth(text, limit=MAX_CONTAINER_DEPTH):
    """Reject excessive structural nesting before JSON object allocation.

    The limit counts simultaneously open arrays and objects, including empty
    containers. Strings are opaque, with backslash escaping one code point.
    The caller must still enforce its raw-byte budget and strict JSON decoding.
    """
    if type(text) is not str or type(limit) is not int or limit < 0:
        raise ValueError('invalid JSON depth input')
    depth = 0
    in_string = False
    escape_at = -1
    for token in _TOKENS.finditer(text):
        pos = token.start()
        char = token.group()
        if in_string:
            if pos == escape_at:
                continue
            if char == '\\':
                escape_at = pos + 1
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
        elif char in '[{':
            depth += 1
            if depth > limit:
                raise ValueError('JSON container nesting budget exceeded')
        elif char in ']}':
            depth -= 1
            if depth < 0:
                raise ValueError('unbalanced JSON container')
    if depth or in_string:
        raise ValueError('unterminated JSON container or string')
