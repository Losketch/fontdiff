const path = require('path');
const fs = require('node:fs');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const TerserPlugin = require('terser-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const WebpackBar = require('webpackbar');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const { collectLicenses, renderAboutPage } = require('./scripts/license-manifest.cjs');

module.exports = {
  entry: './src/web/index.js',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'js/[name].[contenthash:8].js',
    clean: true,
  },
  resolve: {
    alias: {
      '@assets': path.resolve(__dirname, 'assets'),
    },
  },
  experiments: {
    asyncWebAssembly: true,
  },
  module: {
    rules: [
      {
        test: /\.css$/i,
        use: [MiniCssExtractPlugin.loader, 'css-loader'],
      },
      {
        test: /\.(ttf|woff2|wasm)$/i,
        type: 'asset/resource',
        generator: {
          filename: 'assets/[name].[hash:8][ext]'
        }
      },
    ],
  },
  plugins: [
    new WebpackBar(),
    new MiniCssExtractPlugin({
      filename: 'css/[name].[contenthash:8].css'
    }),
    new HtmlWebpackPlugin({
      template: './src/web/index.html',
      // Read page fragments at build time, not through browser fetch().
      // Register dependencies so edits also trigger a dev-server rebuild.
      cache: false,
      templateParameters(compilation) {
        const pages = {};
        for (const name of ['load', 'diff', 'visual', 'map', 'info']) {
          const file = path.resolve(__dirname, 'src/web/pages', name, 'index.html');
          compilation.fileDependencies.add(file);
          pages[name] = fs.readFileSync(file, 'utf8').trimEnd();
        }
        pages.info = renderAboutPage(pages.info, collectLicenses(compilation, __dirname));
        return { pages };
      },
      minify: {
        removeComments: true,
        collapseWhitespace: true,
        removeAttributeQuotes: true
      }
    }),
  ],
  optimization: {
    minimizer: [new TerserPlugin(), new CssMinimizerPlugin()],
    runtimeChunk: 'single',
    splitChunks: {
        chunks: 'initial',
        cacheGroups: {
            vendors: {
                test: /[\\/]node_modules[\\/]/,
                name: 'vendors',
                priority: 10,
            },
        },
    },
  },
  performance: {
      maxAssetSize: 512 * 1024,
      maxEntrypointSize: 384 * 1024,
  },
  devServer: {
    static: './dist',
    port: 8080,
    hot: true,
  },
};
