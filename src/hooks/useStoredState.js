import { useEffect, useState } from 'react';

// localStorage に残す state。壊れた値や使えない環境では初期値で動く
export function useStoredState(key, initial) {
    const [value, setValue] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(key));
            return saved ?? initial;
        } catch {
            return initial;
        }
    });
    useEffect(() => {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // 保存できなくても、この起動の間は使える
        }
    }, [key, value]);
    return [value, setValue];
}
