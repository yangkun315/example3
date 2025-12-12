// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/token/ERC721/IERC721Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/token/ERC20/IERC20Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

/**
 * @title NFTAuctionV1
 * @dev NFT 拍卖合约的可升级版本（UUPS 模式）
 */
contract NFTAuctionV1 is Initializable, OwnableUpgradeable, ReentrancyGuardUpgradeable, UUPSUpgradeable {
    // 拍卖结构体
    struct Auction {
        address seller;           // 卖家地址
        address nftContract;       // NFT 合约地址
        uint256 tokenId;           // NFT token ID
        uint256 startTime;         // 拍卖开始时间
        uint256 endTime;           // 拍卖结束时间
        uint256 startingPrice;     // 起拍价（以 wei 为单位）
        address paymentToken;      // 支付代币地址（address(0) 表示以太坊）
        address highestBidder;     // 当前最高出价者
        uint256 highestBid;        // 当前最高出价
        bool ended;                // 拍卖是否已结束
    }

    // 拍卖 ID => 拍卖信息
    mapping(uint256 => Auction) public auctions;
    
    // 拍卖 ID 计数器
    uint256 private _auctionIdCounter;
    
    // Chainlink 价格预言机地址映射
    mapping(address => address) public priceFeeds;
    
    // 出价者可以撤回的出价金额
    mapping(uint256 => mapping(address => uint256)) public pendingReturns;

    // 事件
    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed seller,
        address indexed nftContract,
        uint256 tokenId,
        uint256 startTime,
        uint256 endTime,
        uint256 startingPrice,
        address paymentToken
    );

    event BidPlaced(
        uint256 indexed auctionId,
        address indexed bidder,
        uint256 bidAmount,
        uint256 bidAmountInUSD
    );

    event AuctionEnded(
        uint256 indexed auctionId,
        address indexed winner,
        uint256 finalBid
    );

    event PriceFeedUpdated(address indexed token, address indexed priceFeed);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev 初始化函数（替代构造函数）
     */
    function initialize(address initialOwner) public initializer {
        __Ownable_init();
        _transferOwnership(initialOwner);
        __ReentrancyGuard_init();
        __UUPSUpgradeable_init();
    }

    /**
     * @dev UUPS 升级授权函数
     */
    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}

    /**
     * @dev 设置价格预言机地址
     */
    function setPriceFeed(address token, address priceFeed) external onlyOwner {
        priceFeeds[token] = priceFeed;
        emit PriceFeedUpdated(token, priceFeed);
    }

    /**
     * @dev 创建拍卖
     */
    function createAuction(
        address nftContract,
        uint256 tokenId,
        uint256 duration,
        uint256 startingPrice,
        address paymentToken
    ) external returns (uint256) {
        require(duration > 0, "Duration must be greater than 0");
        require(startingPrice > 0, "Starting price must be greater than 0");

        IERC721Upgradeable nft = IERC721Upgradeable(nftContract);
        require(nft.ownerOf(tokenId) == msg.sender, "Not the owner of NFT");
        
        nft.transferFrom(msg.sender, address(this), tokenId);

        uint256 auctionId = _auctionIdCounter;
        _auctionIdCounter++;

        auctions[auctionId] = Auction({
            seller: msg.sender,
            nftContract: nftContract,
            tokenId: tokenId,
            startTime: block.timestamp,
            endTime: block.timestamp + duration,
            startingPrice: startingPrice,
            paymentToken: paymentToken,
            highestBidder: address(0),
            highestBid: 0,
            ended: false
        });

        emit AuctionCreated(
            auctionId,
            msg.sender,
            nftContract,
            tokenId,
            block.timestamp,
            block.timestamp + duration,
            startingPrice,
            paymentToken
        );

        return auctionId;
    }

    /**
     * @dev 使用以太坊出价
     */
    function bidWithETH(uint256 auctionId) external payable nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(block.timestamp >= auction.startTime, "Auction not started");
        require(block.timestamp < auction.endTime, "Auction already ended");
        require(auction.paymentToken == address(0), "This auction uses ERC20 token");
        require(msg.value > auction.highestBid, "Bid must be higher than current highest bid");
        require(msg.value >= auction.startingPrice, "Bid must be at least starting price");

        if (auction.highestBidder != address(0)) {
            pendingReturns[auctionId][auction.highestBidder] += auction.highestBid;
        }

        auction.highestBidder = msg.sender;
        auction.highestBid = msg.value;

        uint256 bidAmountInUSD = getPriceInUSD(address(0), msg.value);

        emit BidPlaced(auctionId, msg.sender, msg.value, bidAmountInUSD);
    }

    /**
     * @dev 使用 ERC20 代币出价
     */
    function bidWithERC20(uint256 auctionId, uint256 bidAmount) external nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(block.timestamp >= auction.startTime, "Auction not started");
        require(block.timestamp < auction.endTime, "Auction already ended");
        require(auction.paymentToken != address(0), "This auction uses ETH");
        require(bidAmount > auction.highestBid, "Bid must be higher than current highest bid");
        require(bidAmount >= auction.startingPrice, "Bid must be at least starting price");

        IERC20Upgradeable token = IERC20Upgradeable(auction.paymentToken);
        require(token.transferFrom(msg.sender, address(this), bidAmount), "Token transfer failed");

        if (auction.highestBidder != address(0)) {
            pendingReturns[auctionId][auction.highestBidder] += auction.highestBid;
            require(token.transfer(auction.highestBidder, auction.highestBid), "Refund failed");
        }

        auction.highestBidder = msg.sender;
        auction.highestBid = bidAmount;

        uint256 bidAmountInUSD = getPriceInUSD(auction.paymentToken, bidAmount);

        emit BidPlaced(auctionId, msg.sender, bidAmount, bidAmountInUSD);
    }

    /**
     * @dev 撤回出价
     */
    function withdraw(uint256 auctionId) external nonReentrant {
        uint256 amount = pendingReturns[auctionId][msg.sender];
        require(amount > 0, "No funds to withdraw");

        pendingReturns[auctionId][msg.sender] = 0;
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        require(success, "Withdrawal failed");
    }

    /**
     * @dev 结束拍卖
     */
    function endAuction(uint256 auctionId) external virtual nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(
            block.timestamp >= auction.endTime || auction.highestBidder != address(0),
            "Auction not ended yet"
        );

        auction.ended = true;

        IERC721Upgradeable nft = IERC721Upgradeable(auction.nftContract);

        if (auction.highestBidder != address(0)) {
            nft.transferFrom(address(this), auction.highestBidder, auction.tokenId);

            if (auction.paymentToken == address(0)) {
                (bool success, ) = payable(auction.seller).call{value: auction.highestBid}("");
                require(success, "Transfer to seller failed");
            } else {
                IERC20Upgradeable token = IERC20Upgradeable(auction.paymentToken);
                require(
                    token.transfer(auction.seller, auction.highestBid),
                    "Transfer to seller failed"
                );
            }
        } else {
            nft.transferFrom(address(this), auction.seller, auction.tokenId);
        }

        emit AuctionEnded(auctionId, auction.highestBidder, auction.highestBid);
    }

    /**
     * @dev 获取代币或以太坊的 USD 价格
     */
    function getPriceInUSD(address token, uint256 amount) public view returns (uint256) {
        address priceFeedAddress = priceFeeds[token];
        require(priceFeedAddress != address(0), "Price feed not set for this token");

        AggregatorV3Interface priceFeed = AggregatorV3Interface(priceFeedAddress);
        (, int256 price, , , ) = priceFeed.latestRoundData();
        require(price > 0, "Invalid price data");

        return (amount * uint256(price)) / 1e8;
    }

    /**
     * @dev 获取拍卖信息
     */
    function getAuction(uint256 auctionId) external view returns (Auction memory) {
        return auctions[auctionId];
    }

    /**
     * @dev 获取下一个拍卖 ID
     */
    function getNextAuctionId() external view returns (uint256) {
        return _auctionIdCounter;
    }

    /**
     * @dev 获取合约版本（用于升级测试）
     */
    function version() external pure virtual returns (string memory) {
        return "1.0.0";
    }
}

