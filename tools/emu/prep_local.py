"""准备现代游戏测试数据；不依赖原版存档或字库。"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
TMP = os.path.join(ROOT, "tools", "work")

def main():
    os.makedirs(TMP, exist_ok=True)
    import make_test_bundle as mb
    mb.bundle(ROOT, out=os.path.join(TMP, "ui_bundle.js"))
    print("Modern test bundle ready; each test encodes its own Unicode world seed.")

if __name__ == "__main__":
    main()
