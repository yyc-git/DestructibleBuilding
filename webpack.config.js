const fs = require("fs");
const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const CopyWebpackPlugin = require("copy-webpack-plugin");

const dracoDir = path.dirname(
  require.resolve("three/examples/jsm/libs/draco/gltf/draco_decoder.js")
);

class CopyPublic {
  apply(compiler) {
    compiler.hooks.afterEmit.tap("CopyPublic", () => {
      const from = path.resolve(__dirname, "public");
      const to = path.resolve(__dirname, "dist");
      if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
    });
  }
}

module.exports = {
  entry: {
    bundle: path.resolve(__dirname, "src/main.ts"),
    lodSwitch: path.resolve(__dirname, "src/lodSwitch.ts"),
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "[name].js",
    clean: true,
  },
  resolve: {
    extensions: [".ts", ".js"],
    extensionAlias: { ".js": [".ts", ".js"] },
    // 单一 three 实例：把精确 "three" 钉到本包 node_modules 下的 r159
    alias: {
      three$: path.resolve(__dirname, "node_modules/three"),
    },
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        use: "ts-loader",
        exclude: /node_modules/,
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "index.html"),
      inject: "body",
      chunks: ["bundle"],
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(__dirname, "lod-switch.html"),
      filename: "lod-switch.html",
      inject: "body",
      chunks: ["lodSwitch"],
    }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: dracoDir,
          to: path.resolve(__dirname, "dist/assets/draco"),
        },
      ],
    }),
    new CopyPublic(),
  ],
  performance: { hints: false },
  devServer: {
    static: { directory: path.resolve(__dirname, "dist"), publicPath: "/" },
    port: 7105,
    host: "127.0.0.1",
    hot: false,
    devMiddleware: { writeToDisk: true },
  },
};
