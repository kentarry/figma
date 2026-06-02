import { NodeParser } from '../public/js/node-parser.js';
import { CodeGenerator } from '../public/js/code-generator.js';

console.log('🧪 Starting visual editor unit tests...');

// 1. Verify NodeParser Text Deduplication
const parser = new NodeParser();

const mockFigmaTree = {
  id: 'root',
  name: 'ingame_screen',
  type: 'FRAME',
  visible: true,
  children: [
    {
      id: 'text-node-original',
      name: 'cost_text',
      type: 'TEXT',
      characters: '10,000',
      visible: true,
      absoluteBoundingBox: { x: 100, y: 150, width: 80, height: 20 }
    },
    {
      id: 'group-container',
      name: 'nested_group',
      type: 'GROUP',
      visible: true,
      children: [
        {
          id: 'text-node-duplicate', // Outlined duplication shadow layer inside a nested group
          name: 'cost_text',
          type: 'TEXT',
          characters: '10,000',
          visible: true,
          absoluteBoundingBox: { x: 102, y: 151, width: 80, height: 20 } // Within 6px threshold
        }
      ]
    },
    {
      id: 'text-node-distinct',
      name: 'other_text',
      type: 'TEXT',
      characters: '5/10',
      visible: true,
      absoluteBoundingBox: { x: 100, y: 200, width: 40, height: 20 }
    }
  ]
};

const parsedNode = parser.parse(mockFigmaTree);
console.log('Children count after parse:', parsedNode.children.length);

const ids = [];
const collectIds = (node) => {
  if (!node) return;
  ids.push(node.id);
  if (node.children) {
    for (const child of node.children) collectIds(child);
  }
};
collectIds(parsedNode);

const hasOriginal = ids.includes('text-node-original');
const hasDuplicate = ids.includes('text-node-duplicate');
const hasDistinct = ids.includes('text-node-distinct');

if (hasOriginal && !hasDuplicate && hasDistinct) {
  console.log('✅ NodeParser global text deduplication: PASS');
} else {
  console.error('❌ NodeParser global text deduplication: FAIL', {
    hasOriginal,
    hasDuplicate,
    hasDistinct
  });
  process.exit(1);
}

// 2. Verify CodeGenerator Image Error Handler
const codeGenerator = new CodeGenerator();
const parsedImageNode = {
  id: 'img-node',
  name: 'btn_re',
  type: 'FRAME',
  className: 'btn_re',
  htmlTag: 'img',
  imageUrl: 'https://figma-url-broken.com/image.png',
  visible: true,
  styles: {
    width: '40px',
    height: '40px'
  }
};

const options = {
  naming: 'kebab-case',
  units: 'px',
  includeReset: false,
  useCssVariables: false
};

const code = codeGenerator.generate(parsedImageNode, options);
console.log('Generated HTML output for image:\n', code.html);

const expectedOnError = "onerror=\"this.onerror=null;this.src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';this.style.background='#333';this.style.objectFit='contain';\"";
const hasFallbackStr = code.html.includes(expectedOnError);

if (hasFallbackStr) {
  console.log('✅ CodeGenerator image onerror base64 fallback: PASS');
} else {
  console.error('❌ CodeGenerator image onerror base64 fallback: FAIL');
  process.exit(1);
}

console.log('🎉 All visual editor unit tests passed successfully!');
